import { Hono } from 'hono'
import { keepProblem, openPage, pagesFor } from './pages'
import { who, type Env } from './route-context'

// #1410: reading pages. Saving one is the normal row save of the Page Table.
export const pageRoutes = new Hono<Env>()

pageRoutes.get('/api/pages', async (c) => c.json({ pages: await pagesFor(who(c)) }))

pageRoutes.get('/api/pages/:name', async (c) => c.json(await openPage(who(c), c.req.param('name'), c.req.query('live') !== undefined)))

pageRoutes.post('/api/pages/:name/problem', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  await keepProblem(who(c), c.req.param('name'), body?.problem, body?.updated_at)
  return c.json({ kept: true })
})
