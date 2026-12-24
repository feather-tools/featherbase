import { Hono } from 'hono'
import { CHOICE_KB, PLATFORM_CHOICES, choiceBytes, withChoice, type OwnChoices } from 'shared'
import { sql, withTransaction } from './db'
import { AppError } from './errors'
import { activeApps } from './app-lifecycle'
import { who, type Env } from './route-context'

// #1673, #1800: a person's own choices in an app (how a list is laid out, say), so they follow the person to every
// device. A page asks for all of an app's at once and saves one at a time (useSavedChoice, packages/ui-kit). The
// platform's own (the sidebar, the Admin's pages) are kept the same way, as the app `featherbase`, a name no app may
// have. They live in the Admin's store of such choices, one record per person and app beside those per person and Table.
// Whose they are comes only from the sign-in: while viewing as or acting as someone, both calls run as the tester
// (view-as.ts).

/** One app's record in user_settings, named as the store's other records of no Table are (`__navigation`). */
const recordOf = (app: string) => `__app:${app}`

const NAME_LENGTH = 80
const PER_LENGTH = 500
const APP_KB = 64

function runningApp(app: string): string {
  if (app !== PLATFORM_CHOICES && !activeApps.has(app)) throw new AppError('NotFoundError', 'No such app')
  return app
}

export const appChoiceRoutes = new Hono<Env>()

appChoiceRoutes.get('/api/app_choices/:app', async (c) => {
  const app = runningApp(c.req.param('app'))
  c.header('Cache-Control', 'no-store')
  const [row] = await sql`select settings from user_settings where "user" = ${who(c)} and table_name = ${recordOf(app)}`
  return c.json({ choices: row?.settings ?? {} })
})

// A null clears the choice. `per` names the list or record it is kept for, when it is kept for each.
appChoiceRoutes.put('/api/app_choices/:app/:name', async (c) => {
  const app = runningApp(c.req.param('app'))
  const name = c.req.param('name')
  const { value, per } = ((await c.req.json().catch(() => null)) ?? {}) as { value?: unknown; per?: unknown }
  if (value === undefined || (per !== undefined && typeof per !== 'string')) throw new AppError('BadRequestError', 'Expected { value }')
  if (name.length > NAME_LENGTH) throw new AppError('ValidationError', `A choice's name may be up to ${NAME_LENGTH} characters`)
  if (per && per.length > PER_LENGTH) throw new AppError('ValidationError', `What a choice is kept for may be named in up to ${PER_LENGTH} characters`)
  if (choiceBytes(value) > CHOICE_KB * 1024) throw new AppError('ValidationError', `A choice may hold up to ${CHOICE_KB} KB`)
  // The record is held while it changes, so two pages saving at once keep both choices.
  await withTransaction(async () => {
    const mine = sql`"user" = ${who(c)} and table_name = ${recordOf(app)}`
    await sql`insert into user_settings ("user", table_name, settings) values (${who(c)}, ${recordOf(app)}, ${{} as unknown as string}) on conflict do nothing`
    const [row] = await sql`select settings from user_settings where ${mine} for update`
    const next = withChoice(row!.settings as OwnChoices, name, value, per)
    if (value !== null && choiceBytes(next) > APP_KB * 1024)
      throw new AppError('ValidationError', `This app's choices for you are full: they may hold up to ${APP_KB} KB together`)
    await sql`update user_settings set settings = ${next as unknown as string}, updated_at = now() where ${mine}`
  })
  return c.json({ ok: true })
})
