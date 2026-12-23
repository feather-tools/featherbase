import { Hono } from 'hono'
import { appAsCode, zipOf } from './app-code'
import { addableTo, openMadeApp } from './made-apps'
import { who, type Env } from './route-context'

// #1757: reading an app made inside Featherbase. Making and changing one is the normal row save of the Table App.
export const madeAppRoutes = new Hono<Env>()

madeAppRoutes.get('/api/made_apps/:name', async (c) => c.json(await openMadeApp(who(c), c.req.param('name'))))

madeAppRoutes.get('/api/made_apps/:name/addable', async (c) => c.json(await addableTo(who(c), c.req.param('name'))))

// Save As Code: the app as the files of a folder, to read on the screen, and the same files as one zip.
madeAppRoutes.get('/api/made_apps/:name/code', async (c) => c.json(await appAsCode(who(c), c.req.param('name'))))

madeAppRoutes.get('/api/made_apps/:name/code.zip', async (c) => {
  const code = await appAsCode(who(c), c.req.param('name'))
  return c.body(zipOf(code) as never, 200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${code.folder}.zip"` })
})
