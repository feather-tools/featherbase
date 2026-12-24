import { Hono } from 'hono'
import { who, type Env } from './route-context'
import { AppError } from './errors'
import { assertSystemManager, isPrivileged } from './permissions'
import { getDoc } from './document'
import { withTransaction } from './db'
import { accessApps, allowDuty, appAccess, changeLevel, giveApp, personAccess, recordActions, removeDuty, resetLevel, takeApp, whyInApp } from './app-rights'

// #1772: who has which app, at what level, with which jobs, and why. Only a System Manager gives, takes or
// changes, so nobody gives more than they hold; a person may read why they themselves can do something. Every change is one transaction, grants included.
export const appRightsRoutes = new Hono<Env>()

const asManager = async (c: Parameters<typeof who>[0]) => { const user = who(c); await assertSystemManager(user); return user }

appRightsRoutes.get('/api/app_rights/apps', async (c) => { await asManager(c); return c.json({ apps: await accessApps() }) })
appRightsRoutes.get('/api/app_rights/app/:app', async (c) => { await asManager(c); return c.json(await appAccess(c.req.param('app'))) })
appRightsRoutes.get('/api/app_rights/person/:person', async (c) => { await asManager(c); return c.json(await personAccess(c.req.param('person'))) })

appRightsRoutes.get('/api/app_rights/why/:person/:app', async (c) => {
  const user = who(c)
  if (user !== c.req.param('person')) await assertSystemManager(user)
  return c.json(await whyInApp(c.req.param('person'), c.req.param('app')))
})

for (const [path, change] of [['give', giveApp], ['take', takeApp], ['allow', allowDuty], ['disallow', removeDuty], ['change_level', changeLevel], ['reset_level', resetLevel]] as const)
  appRightsRoutes.post(`/api/app_rights/${path}`, async (c) => {
    const user = await asManager(c)
    const body: unknown = await c.req.json().catch(() => { throw new AppError('ValidationError', 'Expected JSON') })
    return c.json(await withTransaction<unknown>(() => change(user, body)))
  })

// The buttons one record offers this person: the actions its app declares on its Table that they may use now.
appRightsRoutes.get('/api/app_rights/record_actions/:table/:row', async (c) => {
  const user = who(c)
  const row = await getDoc(c.req.param('table'), c.req.param('row'), user)
  return c.json({ actions: await recordActions(user, c.req.param('table'), row, await isPrivileged(user)) })
})
