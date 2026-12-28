import { Hono } from 'hono'
import { noticesOf, unreadNotices } from './notice-list'
import { who, type Env } from './route-context'

// #1669: the bell. Each route acts on the caller's own notices alone: while viewing as someone, on theirs, to read only.
export const noticeRoutes = new Hono<Env>()

noticeRoutes.get('/api/notices', async (c) => c.json(await noticesOf(who(c), c.req.query('limit'))))

/** RT-003: the number on the bell. */
noticeRoutes.get('/api/unread_count', async (c) => c.json({ count: await unreadNotices(who(c)) }))
