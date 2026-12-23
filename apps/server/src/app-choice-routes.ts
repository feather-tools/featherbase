import { Hono } from 'hono'
import { sql } from './db'
import { AppError } from './errors'
import { activeApps } from './app-lifecycle'
import { who, type Env } from './route-context'

// #1673: a person's own choices in an app (how a list is laid out, say), so they follow the person to every device.
// They live in the Admin's store of such choices, one record per person and app beside those per person and Table, each
// choice under its name. Whose they are comes only from the sign-in: while viewing as or acting as someone, both
// calls run as the tester (view-as.ts).

/** One app's record in user_settings, named as the store's other records of no Table are (`__navigation`). */
const recordOf = (app: string) => `__app:${app}`

const NAME_LENGTH = 80
const CHOICE_KB = 8
const APP_KB = 64

function runningApp(app: string): string {
  if (!activeApps.has(app)) throw new AppError('NotFoundError', 'No such app')
  return app
}

export const appChoiceRoutes = new Hono<Env>()

appChoiceRoutes.get('/api/app_choices/:app/:name', async (c) => {
  const app = runningApp(c.req.param('app'))
  c.header('Cache-Control', 'no-store')
  const [row] = await sql`
    select settings -> ${c.req.param('name')}::text as value from user_settings
    where "user" = ${who(c)} and table_name = ${recordOf(app)}`
  return c.json({ value: row?.value ?? null })
})

// A null clears the choice.
appChoiceRoutes.put('/api/app_choices/:app/:name', async (c) => {
  const app = runningApp(c.req.param('app'))
  const name = c.req.param('name')
  const body = (await c.req.json().catch(() => null)) as { value?: unknown } | null
  if (body?.value === undefined) throw new AppError('BadRequestError', 'Expected { value }')
  if (name.length > NAME_LENGTH) throw new AppError('ValidationError', `A choice's name may be up to ${NAME_LENGTH} characters`)
  if (body.value === null) {
    await sql`update user_settings set settings = settings - ${name}::text, updated_at = now()
      where "user" = ${who(c)} and table_name = ${recordOf(app)}`
    return c.json({ ok: true })
  }
  if (Buffer.byteLength(JSON.stringify(body.value)) > CHOICE_KB * 1024)
    throw new AppError('ValidationError', `A choice may hold up to ${CHOICE_KB} KB`)
  // One statement, so two pages saving at once keep both choices and neither passes the limit.
  const saved = await sql`
    insert into user_settings ("user", table_name, settings, updated_at)
    values (${who(c)}, ${recordOf(app)}, ${{ [name]: body.value } as unknown as string}, now())
    on conflict ("user", table_name) do update set settings = user_settings.settings || excluded.settings, updated_at = now()
      where octet_length((user_settings.settings || excluded.settings)::text) <= ${APP_KB * 1024}
    returning 1`
  if (!saved.length) throw new AppError('ValidationError', `This app's choices for you are full: they may hold up to ${APP_KB} KB together`)
  return c.json({ ok: true })
})
