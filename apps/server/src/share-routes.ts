import { Hono } from 'hono'
import { who, type Env } from './route-context'
import { changeShare, giveShare, recordShares, takeBackShare } from './shares'

// #1661: sharing one record with one person. Each route acts for the caller, and the server decides what they may give.
export const shareRoutes = new Hono<Env>()

shareRoutes.get('/api/shares/:table/:row_id', async (c) =>
  c.json(await recordShares(who(c), { table: c.req.param('table'), row_id: c.req.param('row_id') })))

shareRoutes.post('/api/shares', async (c) => c.json(await giveShare(who(c), await c.req.json().catch(() => null)), 201))

shareRoutes.patch('/api/shares/:id', async (c) => {
  await changeShare(who(c), c.req.param('id'), await c.req.json().catch(() => null))
  return c.json({ ok: true })
})

shareRoutes.delete('/api/shares/:id', async (c) => {
  await takeBackShare(who(c), c.req.param('id'))
  return c.json({ ok: true })
})
