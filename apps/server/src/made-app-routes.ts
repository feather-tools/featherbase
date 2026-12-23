import { Hono } from 'hono'
import { addableTo, openMadeApp } from './made-apps'
import { who, type Env } from './route-context'

// #1757: reading an app made inside Featherbase. Making and changing one is the normal row save of the Table App.
export const madeAppRoutes = new Hono<Env>()

madeAppRoutes.get('/api/made_apps/:name', async (c) => c.json(await openMadeApp(who(c), c.req.param('name'))))

madeAppRoutes.get('/api/made_apps/:name/addable', async (c) => c.json(await addableTo(who(c), c.req.param('name'))))
