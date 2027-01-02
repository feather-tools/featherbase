import { Hono } from 'hono'
import { AppError } from './errors'
import { getMeta, resolveTableName } from './meta'
import { whatUsesColumn } from './column-uses'
import { createTable, deleteTable, setIdPattern, syncAdminRights, updateTable } from './table-engine'
import { renameColumn, renameTable } from './table-rename'
import { deleteBatchTables, getBatch, listBatches } from './import-batches'
import { archiveTable, unarchiveTable } from './table-archive'
import { assertPermission } from './permissions'
import { packageRulesOn } from './package-rules'
import { ensureHomePageForTable } from './home-pages'
import { who, type Env } from './route-context'
import { access } from './declared-access'
import { asDefined } from './worked-out-columns'

export const tableDefRoutes = new Hono<Env>()

// #1772: a change to a Table can end what the Admin's jobs give on it (archived, made a Table that decides access,
// deleted). The Admin's compiled rights are rebuilt after every change that went through.
tableDefRoutes.use('/api/table_def/*', async (c, next) => {
  await next()
  if (c.req.method === 'GET' || !c.res.ok) return
  await syncAdminRights()
})

// #74: `system` marks tables created by the migration chain. It is set only
// by migrations/seeds (through createTable directly) — a table created or
// updated over the API can never claim it.
function rejectSystemClaim(body: Record<string, unknown>) {
  if (body.system)
    throw new AppError('ValidationError', 'Invalid Table definition', {
      system: 'system is reserved for platform tables and cannot be set over the API',
    })
}

// #1728: whether a column's files are public is said by the platform's migrations and an app's manifest, never over
// the API. A change of a Table may send it back as it is stored, as the Admin's Table editor does.
const PUBLIC_FILES_REFUSED = "Whether a column's files are public is set by the platform or an app's manifest, not here"
function rejectPublicFiles(body: Record<string, unknown>, stored: Map<string, boolean> = new Map()) {
  const columns = Array.isArray(body.columns) ? body.columns as Record<string, unknown>[] : []
  for (const column of columns)
    if (column.public_files != null && Boolean(column.public_files) !== (stored.get(String(column.column_name)) ?? false))
      throw new AppError('ValidationError', 'Invalid Table definition', { public_files: PUBLIC_FILES_REFUSED })
}

tableDefRoutes.post('/api/table_def', access.systemManager, async (c) => {
  const body = (await c.req.json()) as Record<string, unknown>
  rejectSystemClaim(body)
  rejectPublicFiles(body)
  const meta = await createTable(body)
  // #80: a table you build never vanishes from navigation — its module's
  // home page is created on demand and the table's link appended.
  if (meta.kind !== 'sub_table') await ensureHomePageForTable(meta.name, meta.module)
  return c.json(meta, 201)
})

// NAM-001: change how a Table names new rows, without resending its schema.
tableDefRoutes.put('/api/table_def/:name/id_pattern', access.systemManager, async (c) => {
  const body = (await c.req.json()) as { id_pattern?: unknown }
  if (typeof body.id_pattern !== 'string')
    throw new AppError('ValidationError', 'Expected { id_pattern }')
  return c.json(await setIdPattern(c.req.param('name'), body.id_pattern))
})

// ADR 0037 §1: the rules other apps add to this Table, for its settings page ("Rules from other
// apps"), in the order they run. Anyone who may read the Table may see what refuses its saves.
tableDefRoutes.get('/api/table_def/:name/rules', async (c) => {
  const table = await resolveTableName(c.req.param('name'))
  await getMeta(table)
  await assertPermission(who(c), table, 'read')
  return c.json({ table, rules: await packageRulesOn(table) })
})

// #2010: what uses a column, before it is renamed, changed or removed. Anyone who reads the Table and the column may
// ask; what they may not open is not named.
tableDefRoutes.get('/api/table_def/:name/columns/:column/uses', access.signedIn, async (c) =>
  c.json(await whatUsesColumn(c.req.param('name'), c.req.param('column'), who(c))))

// #206 (issue #197): the file-imports that have run, each rolled up from its
// Import Log parts — which Tables it created, which it added to, and what
// landed. This is a reading of the Import Log, so it answers to the Import
// Log's own read permission (own_rows_only included) rather than to merely
// holding a session; listBatches enforces that from the user it is given.
tableDefRoutes.get('/api/import/batches', async (c) => {
  const limit = Number(c.req.query('limit') ?? '')
  return c.json({
    batches: await listBatches(who(c), Number.isFinite(limit) ? limit : undefined),
  })
})

tableDefRoutes.get('/api/import/batches/:id', async (c) => {
  return c.json(await getBatch(who(c), c.req.param('id')))
})

// #207: delete every Table one import CREATED. Only the created ones — a
// Table that merely received rows is undone by the per-run revert, which is
// offered separately and does not destroy data the import never made.
tableDefRoutes.post('/api/import/batches/:id/delete_tables', async (c) => {
  return c.json(await deleteBatchTables(c.req.param('id'), who(c)))
})

// DEL-R1/R2 (docs/specs/0003-table-deletion.md): delete a Table outright.
tableDefRoutes.delete('/api/table_def/:name', access.systemManager, async (c) => {
  await deleteTable(c.req.param('name'), who(c))
  return c.json({ ok: true })
})

// #209 (issue #197): rename a column in place, keeping its data. PUT
// /api/table_def/:name matches columns BY NAME, so a changed name there reads
// as delete-plus-add, which it refuses (#250) — hence this route.
tableDefRoutes.post('/api/table_def/:name/rename_column', access.systemManager, async (c) => {
  const body = (await c.req.json()) as { from?: unknown; to?: unknown }
  if (typeof body.from !== 'string' || typeof body.to !== 'string')
    throw new AppError('ValidationError', 'Expected { from, to }')
  return c.json(await renameColumn(c.req.param('name'), body.from, body.to, who(c)))
})

// #905: archive a custom Table, or bring it back. Its rows stay readable.
tableDefRoutes.post('/api/table_def/:name/archive', access.systemManager, async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { note?: unknown }
  return c.json(await archiveTable(await resolveTableName(c.req.param('name')), who(c), body.note))
})

tableDefRoutes.post('/api/table_def/:name/unarchive', access.systemManager, async (c) => {
  return c.json(await unarchiveTable(await resolveTableName(c.req.param('name')), who(c)))
})

// #871, #1523: rename a Table (an app's too), carrying everything that names it.
tableDefRoutes.post('/api/table_def/:name/rename', access.systemManager, async (c) => {
  const body = (await c.req.json()) as { to?: unknown }
  if (typeof body.to !== 'string') throw new AppError('ValidationError', 'Expected { to }')
  const from = await resolveTableName(c.req.param('name'))
  // ADR 0037: other apps' rules name the Table by its old name, so they stop; shown, not refused.
  const stopped = await packageRulesOn(from)
  return c.json({ ...(await renameTable(from, body.to, who(c))), stopped_rules: stopped })
})

tableDefRoutes.put('/api/table_def/:name', access.systemManager, async (c) => {
  const body = (await c.req.json()) as Record<string, unknown> & { drop_columns?: boolean; remove_columns?: unknown }
  rejectSystemClaim(body)
  const stored = await getMeta(await resolveTableName(c.req.param('name')))
  rejectPublicFiles(body, new Map(stored.columns.map((column) => [column.column_name, Boolean(column.public_files)])))
  const { drop_columns, remove_columns, ...def } = body
  // #2001: the Table's description gives a Lookup or a Count as it is drawn; a change sends it back as it is stored.
  if (Array.isArray(def.columns)) def.columns = def.columns.map((column) => (column && typeof column === 'object' ? asDefined(column as Record<string, unknown>) : column))
  if (remove_columns !== undefined && !(Array.isArray(remove_columns) && remove_columns.every((c) => typeof c === 'string')))
    throw new AppError('ValidationError', 'remove_columns must be a list of column names')
  return c.json(await updateTable(c.req.param('name'), def, { drop_columns, remove_columns }))
})
