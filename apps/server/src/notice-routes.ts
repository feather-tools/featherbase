import { Hono } from 'hono'
import { access } from './declared-access'
import { noticesOf, unreadNotices } from './notice-list'
import { markNotices } from './notices'
import { who, type Env } from './route-context'

// #1669: the bell. Each route acts on the caller's own notices alone: while viewing as someone, on theirs, to read only.
export const noticeRoutes = new Hono<Env>()

noticeRoutes.get('/api/notices', access.signedIn, async (c) => c.json(await noticesOf(who(c), c.req.query('limit'))))

/** Which became read, or unread again. */
noticeRoutes.put('/api/notices/read', access.signedIn, async (c) => c.json(await markNotices(who(c), await c.req.json().catch(() => null))))

/** RT-003: the number on the bell. */
noticeRoutes.get('/api/unread_count', access.signedIn, async (c) => c.json({ count: await unreadNotices(who(c)) }))
