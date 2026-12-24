import { Hono } from 'hono'
import { who, type Env } from './route-context'
import { addStar, clearFinishedStars, listStars, moveStar, removeStar } from './stars'

// #1650: a person's own stars on records. Each route acts for the caller alone.
export const starRoutes = new Hono<Env>()

starRoutes.get('/api/stars', async (c) => c.json(await listStars(who(c), c.req.query('wait') === 'all')))

starRoutes.put('/api/stars', async (c) => {
  await addStar(who(c), await c.req.json())
  return c.json({ ok: true })
})

starRoutes.delete('/api/stars/:table/:row_id', async (c) => {
  await removeStar(who(c), { table: c.req.param('table'), row_id: c.req.param('row_id') })
  return c.json({ ok: true })
})

starRoutes.post('/api/stars/move', async (c) => {
  await moveStar(who(c), await c.req.json())
  return c.json({ ok: true })
})

starRoutes.post('/api/stars/clear_finished', async (c) => {
  await clearFinishedStars(who(c))
  return c.json({ ok: true })
})
