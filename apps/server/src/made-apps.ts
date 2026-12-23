// #1757 (ADR 0034): apps made inside Featherbase. The rows of the Table App are for people who may build; everyone
// else reaches an app here, and gets of its sidebar what their own roles let them open. The app decides nothing about
// who may read or change a row (ADR 0033: an app is not a wall).
import { madeAppHref, pageHref, tableHref, type MadeApp, type MadeAppItem, type MadeAppLink } from 'shared'
import { sql } from './db'
import { AppError } from './errors'
import { getRoles, isPrivileged, tableAccessFor } from './permissions'
import { installedAppNames } from './apps'

interface AppRow { name: string; title: string; description: string | null; open_to: MadeApp['open_to']; sidebar: MadeAppItem[]; updated_at: Date }

async function rows(builds: boolean, name?: string): Promise<AppRow[]> {
  return await sql`
    select row_id as name, title, description, open_to, sidebar, updated_at from app
    where retired_at is null
      ${builds ? sql`` : sql`and open_to = 'Everyone'`}
      ${name === undefined ? sql`` : sql`and row_id = ${name}`}
    order by title asc, row_id asc` as unknown as AppRow[]
}

/** Where an Admin address is inside an app: the app's root in place of the Admin's. */
const inside = (app: string, adminHref: string) => `${madeAppHref(app)}${adminHref.slice('/featherbase/admin'.length)}`

/** The apps made here that this person may open, for the app switcher. An installed app of the same name takes a made
 *  app's place (`installed`): the made one was saved as code and that code is what runs now. */
export async function madeAppsFor(user: string, installed: ReadonlySet<string>) {
  const builds = await isPrivileged(user)
  return (await rows(builds)).filter((app) => !installed.has(app.name)).map((app) => ({
    name: app.name, title: app.title, href: madeAppHref(app.name), made: true as const,
    ...(app.description && { summary: app.description }),
  }))
}

/** One app, with what this person may open of its sidebar. */
export async function openMadeApp(user: string, name: string): Promise<MadeApp> {
  const builds = await isPrivileged(user)
  // Saved as code and installed, the app in code is the one there is: the made one gives way to it everywhere.
  if ((await installedAppNames()).includes(name)) throw new AppError('NotFoundError', `"${name}" is an installed app now. Open it where you switch between apps.`)
  const [app] = await rows(builds, name)
  if (!app) throw new AppError('NotFoundError', `There is no app "${name}"`)
  const items = Array.isArray(app.sidebar) ? app.sidebar : []
  const named = (kind: MadeAppItem['kind']) => items.filter((item) => item.kind === kind).map((item) => item.name)
  const pages = named('Page').length
    ? await sql`select row_id as name, title, status from page where retired_at is null and row_id in ${sql(named('Page'))}`
    : []
  const tables = named('Table').length
    ? await sql`select name, label from table_def where archived_at is null and name in ${sql(named('Table'))}`
    : []
  const readable = builds ? null : new Set((await tableAccessFor(user, await getRoles(user))).readable)
  const sidebar: MadeAppLink[] = []
  for (const item of items) {
    if (item.kind === 'Page') {
      const page = pages.find((row) => row.name === item.name)
      if (!page || (page.status !== 'Published' && !builds)) continue
      sidebar.push({ ...item, label: item.label ?? page.title, href: inside(app.name, pageHref(item.name)), ...(page.status !== 'Published' && { draft: true }) })
    } else {
      const table = tables.find((row) => row.name === item.name)
      if (!table || (readable && !readable.has(item.name))) continue
      sidebar.push({ ...item, label: item.label ?? table.label ?? item.name, href: inside(app.name, tableHref(item.name)) })
    }
  }
  return { name: app.name, title: app.title, description: app.description, open_to: app.open_to, builds, sidebar, ...(builds && { items }), updated_at: app.updated_at.toISOString() }
}

/** The pages and Tables a builder can still put in an app's sidebar. */
export async function addableTo(user: string, name: string): Promise<{ pages: { name: string; title: string }[]; tables: { name: string; label: string }[] }> {
  if (!(await isPrivileged(user))) throw new AppError('PermissionError', 'Only people who may build can change an app')
  const [app] = await rows(true, name)
  if (!app) throw new AppError('NotFoundError', `There is no app "${name}"`)
  const has = (kind: MadeAppItem['kind']) => new Set(app.sidebar.filter((item) => item.kind === kind).map((item) => item.name))
  const pages = await sql`select row_id as name, title from page where retired_at is null order by title asc`
  const tables = await sql`select name, coalesce(label, name) as label from table_def where archived_at is null and kind = 'table' and not system order by 2 asc`
  return {
    pages: pages.filter((page) => !has('Page').has(page.name)) as unknown as { name: string; title: string }[],
    tables: tables.filter((table) => !has('Table').has(table.name)) as unknown as { name: string; label: string }[],
  }
}
