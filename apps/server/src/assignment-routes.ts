import { Hono } from 'hono'
import { namesFor } from './actor-names'
import { sql } from './db'
import { getDoc } from './document'
import { getMeta } from './meta'
import { openablePeople } from './people-directory'
import { who, type Env } from './route-context'

// #1658: who a row is assigned to, for everyone who can open the row (the Admin and any app's page). The name
// needs no right to read people, as a row's "changed by" doesn't (#1224); nothing else about the person or their
// to-do is said. `can_open`: whether the viewer may open that person. Assigning is POST /api/assign (index.ts).
export const assignmentRoutes = new Hono<Env>()

assignmentRoutes.get('/api/assignments/:table/:name', async (c) => {
  const viewer = who(c)
  const [table, name] = [c.req.param('table'), c.req.param('name')]
  // Refused here when the viewer may not open the row.
  await getDoc(table, name, viewer)
  const meta = await getMeta(table)
  const todos = await sql`
    select allocated_to from todo
    where ref_table = ${meta.view_of ?? table} and reference_name = ${name} and todo_status = 'Open' and retired_at is null and allocated_to is not null
    order by created_at, row_id`
  const ids = todos.map((t) => String(t.allocated_to))
  const [names, openable] = [await namesFor(viewer, [], ids), await openablePeople(ids, viewer)]
  return c.json({ assignees: ids.map((id) => ({ id, name: names.get(id) ?? 'Unnamed person', can_open: openable.has(id) })) })
})
