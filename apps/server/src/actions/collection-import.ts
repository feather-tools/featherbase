import { randomUUID } from 'node:crypto'
import { observeUnchangedRows, planImport, same, saveImportedRow } from '../import-corrections'
import { getDoc } from '../document'
import { createHash } from 'node:crypto'
import { broughtBefore, importedFile } from '../import-runs'
import { quoteIdent } from '../sql-identifier'
import { actionTransaction } from '../action-transaction'
import { AppError, errorMessage, orWhenRefused } from '../errors'
import { assertUserPermissions, checkLinksForUpdate, checkRowForInsert, saveSystemRow, validateRowForUpdate } from '../document'
import { ROW_KEY, getMeta, type TableMeta } from '../meta'
import { ALL_COLUMNS, assertDocPermission, assertPermission, hasPermission, includesColumn, isPrivileged, isSharedWith, permissionScope, permittedColumns } from '../permissions'
import { registerCollectionAction, type CollectionActionContext } from '../actions'
import { sql } from '../db'
import { scopedWhere } from '../query'
import { withStablePermissionReads, writesNoRememberedFacts } from '../permission-reads'
import { canRetire, tableRelation, quoteRelation } from '../table-engine'

// IMP-005: bulk import — POST /api/table/:table:import { rows: [...] }.
// The first real collection-action registrant (#61 left the registry empty on
// purpose). Every row goes through saveDoc's full lifecycle — permissions,
// validation, id patterns, automation triggers. Best-effort: bad rows are
// reported by index, good rows still land.
//
// UPS-R1 (spec 0004): an optional `key_column` turns the run into an upsert.
// Each row resolves via UPS-R2 to update / insert / fail; updates go through
// saveDoc's update lifecycle (hooks, validation, versioning — never raw SQL);
// the response and the Import Log carry updated / inserted / failed as
// separate counts. Absent `key_column`, insert-only semantics byte-for-byte.
const MAX_ROWS = 10_000
// Named import threshold (packages/shared/src/import.ts): failures kept in the Import Log's error summary (Q3 owns 'more').
const LOG_ERROR_SAMPLE = 20

interface FailedRow {
  index: number
  message: string
  fields?: Record<string, string>
  /** #1667: the person may not add or change this row; importing it refuses the whole file. */
  forbidden?: true
}

type RowAction = 'update' | 'insert' | 'fail'

interface Resolution {
  action: RowAction
  // update: the matched row, loaded once so the saveDoc update can carry the
  // optimistic-concurrency stamp and the permission preflight the creator.
  row_id?: string
  updated_at?: Date
  created_by?: string
  // #859: the matched row is retired. The update leaves it retired.
  retired?: boolean
  // fail: why, phrased for the per-row report.
  message?: string
}

interface UpsertArgs {
  keyColumn: string
  emptyCells: 'keep' | 'clear'
  // The run's mapped columns — the universe UPS-R3's 'clear' applies to.
  // Empty cells arrive as ABSENT keys (IMP-R8), so clearing needs to know
  // which absences were mapped-but-empty rather than simply unmapped.
  columns: string[] | null
}

// UPS-R2 — match resolution. Keys resolve against the DATABASE, never the
// request (a chunked run must match rows landed by earlier chunks); a key
// duplicated WITHIN the request fails all its rows (last-wins would hide an
// authorship conflict inside one file); a key matching several database rows
// fails with the count (a one-line mass update is UPS-H1 in miniature).
//
// Performance (spec 0004 closure sweep): the lookup casts the key column to
// text for one `= any(...)` scan per request — a seq scan on an unindexed
// key column. That is the stated answer for now: one scan per 500-row chunk,
// not per row; an index-on-demand lands when a real dataset hurts.
// #517: a key is compared with its surrounding whitespace trimmed from BOTH
// sides — the file's value here, the stored value in SQL — so a stored "A1 "
// matches a file's "A1". KEY_PADDING is exactly the set JavaScript's trim()
// removes (the web's duplicate check trims the same way), so both sides
// agree on every character.
export const KEY_PADDING =
  '\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'
// The stored side: the exact expression the key index is built on.
const storedKey = (column: string) => `btrim((${quoteIdent(column)})::text, '${KEY_PADDING}')`

//
// #1667: a row the person can't read counts as not there, as in every list, so
// neither the outcome nor its reason says that it is. `reader` is null for the
// server's own copies, which match every row.
async function resolveRows(
  meta: TableMeta,
  rows: unknown[],
  keyColumn: string,
  reader: string | null,
): Promise<Resolution[]> {
  const keyOf = (row: unknown): string => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return ''
    const v = (row as Record<string, unknown>)[keyColumn]
    return v == null ? '' : String(v).trim()
  }
  const counts = new Map<string, number>()
  for (const row of rows) {
    const k = keyOf(row)
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const wanted = [...counts.keys()]
  const matches = new Map<string, { row_id: string; updated_at: Date; created_by: string; retired: boolean }[]>()
  if (wanted.length) {
    const tbl = await tableRelation(meta.name)
    const key = sql(meta.row_key)
    const retired = canRetire(meta) ? sql`retired_at is not null` : sql`false`
    const found =
      keyColumn === ROW_KEY
        ? await sql`
            select ${key} as row_id, ${key} as k, updated_at, created_by, ${retired} as retired
            from ${sql(tbl)} where ${key} = any(${wanted})`
        : await sql`
            select ${key} as row_id, ${sql.unsafe(storedKey(keyColumn))} as k, updated_at, created_by, ${retired} as retired
            from ${sql(tbl)} where ${sql.unsafe(storedKey(keyColumn))} = any(${wanted})`
    const seen = reader === null || await isPrivileged(reader) ? null
      : await rowsSeenBy(reader, meta, keyColumn, found.map((r) => ({ row_id: String(r.row_id), created_by: String(r.created_by) })))
    for (const r of found) {
      if (seen && !seen.has(String(r.row_id))) continue
      const k = String(r.k)
      if (!matches.has(k)) matches.set(k, [])
      matches.get(k)!.push({
        row_id: String(r.row_id),
        updated_at: r.updated_at as Date,
        created_by: String(r.created_by),
        retired: r.retired === true,
      })
    }
  }
  return rows.map((row) => {
    if (typeof row !== 'object' || row === null || Array.isArray(row))
      return { action: 'fail', message: 'row must be an object' } satisfies Resolution
    const k = keyOf(row)
    if (!k)
      return {
        action: 'fail',
        message: `row has no value in the match key column ${keyColumn}`,
      } satisfies Resolution
    // Every non-blank key was counted above, by the same keyOf.
    if (counts.get(k)! > 1)
      return {
        action: 'fail',
        message: `key ${k} appears more than once in the import`,
      } satisfies Resolution
    const hit = matches.get(k) ?? []
    if (hit.length > 1)
      return {
        action: 'fail',
        message: `key ${k} matches ${hit.length} existing rows`,
      } satisfies Resolution
    if (hit.length === 1)
      return {
        action: 'update',
        row_id: hit[0].row_id,
        updated_at: hit[0].updated_at,
        created_by: hit[0].created_by,
        retired: hit[0].retired,
      } satisfies Resolution
    return { action: 'insert' } satisfies Resolution
  })
}

// Types whose stored text is the text a file sends, so that rows can be looked up by it.
const FOUND_BY_TEXT = new Set(['Data', 'Text', 'Long Text', 'Choice', 'Reference', 'Int', 'Date'])

/** #1759: how many of these rows are already there, however many times: one stored row the person can read holds every
 *  value given. One value alone won't do, since many rows share a shelf. It says nothing about which row to change. */
async function countRowsThere(meta: TableMeta, rows: unknown[], columns: TableMeta['columns'], person: string): Promise<number> {
  const given = rows.map((row) => columns.flatMap((column) => {
    const value = (row as Record<string, unknown> | null)?.[column.column_name]
    const plain = typeof value === 'string' ? value.trim() : value
    return plain == null || plain === '' ? [] : [{ column, value: plain }]
  }))
  // Looked up by the column that tells the most rows apart; the rest is compared here, each in its own type.
  const distinct = (c: TableMeta['columns'][number]) => new Set(given.flatMap((cells) => cells.filter((g) => g.column === c).map((g) => String(g.value))))
  const [seek] = columns.filter((c) => FOUND_BY_TEXT.has(c.column_type)).map((column) => ({ column, values: [...distinct(column)] }))
    .sort((a, b) => b.values.length - a.values.length)
  if (!seek?.values.length) return 0
  const name = seek.column.column_name
  const stored = await sql`select ${sql(meta.row_key)} as row_id, created_by, ${sql.unsafe(storedKey(name))} as sought, ${sql(columns.map((c) => c.column_name))}
    from ${sql(await tableRelation(meta.name))} where ${sql.unsafe(storedKey(name))} = any(${seek.values})`
  const bySought = new Map<string, Record<string, unknown>[]>()
  for (const r of stored) {
    const alike = bySought.get(String(r.sought))
    if (alike) alike.push(r)
    else bySought.set(String(r.sought), [r])
  }
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : value)
  const holders = given.map((cells) => (bySought.get(String(cells.find((g) => g.column === seek.column)?.value)) ?? [])
    .filter((r) => cells.every((g) => same(text(r[g.column.column_name]), g.value, g.column.column_type))))
  const found = [...new Map(holders.flat().map((r) => [String(r.row_id), { row_id: String(r.row_id), created_by: String(r.created_by) }])).values()]
  const seen = await isPrivileged(person) ? null : await rowsSeenBy(person, meta, name, found)
  return holders.filter((held) => held.some((r) => !seen || seen.has(String(r.row_id)))).length
}

/** The metadata column of a match key; the Row ID has none, and whoever reads a row reads its ID. */
const keyDefinition = (meta: TableMeta, keyColumn: string) => meta.columns.find((c) => c.column_name === keyColumn)

/** #1667: which of these rows this person can read, their value in the key column included. The rows any list would
 *  show them, by the list's own rule, and any shared with them. */
export async function rowsSeenBy(person: string, meta: TableMeta, keyColumn: string, found: { row_id: string; created_by: string }[]): Promise<Set<string>> {
  const seen = new Set<string>()
  if (!found.length) return seen
  if (await hasPermission(person, meta.name, 'read')) {
    const { table, where } = await scopedWhere(meta.name, person, [])
    const listed = new Set((await sql`select ${sql(meta.row_key)} as row_id from ${sql(table)}
      where ${where} and ${sql(meta.row_key)} = any(${found.map((r) => r.row_id)})`).map((r) => String(r.row_id)))
    // A grant may reach the key column only on the rows a person added.
    const definition = keyDefinition(meta, keyColumn)
    const everywhere = !definition || includesColumn(await permittedColumns(person, meta.name, 'read', ''), definition)
    for (const row of found) if (listed.has(row.row_id) && (everywhere || row.created_by === person)) seen.add(row.row_id)
  }
  const rest = found.map((r) => r.row_id).filter((row_id) => !seen.has(row_id))
  // Asked once for all of them, so that a file of thousands is not thousands of questions; each hit is judged below.
  const shared = rest.length ? await sql`select distinct share_name from share_in_force
    where share_table = ${meta.name} and share_name = any(${rest}) and (person = ${person} or service_account = ${person}) and read = true` : []
  for (const row_id of shared.map((r) => String(r.share_name)))
    if (await isSharedWith(person, meta.name, row_id, 'read')
      && await orWhenRefused(async () => Boolean(await getDoc(meta.name, row_id, person)), () => false, ['PermissionError', 'NotFoundError'])) seen.add(row_id)
  return seen
}

/** #1667: matching on a column the person can't read would say which values it holds. */
async function assertMayMatchOn(person: string, meta: TableMeta, keyColumn: string): Promise<void> {
  const definition = keyDefinition(meta, keyColumn)
  if (definition && !includesColumn(await permittedColumns(person, meta.name, 'read'), definition))
    throw new AppError('PermissionError', `You can't match on ${definition.label || keyColumn}, because you can't read that column`)
}

/** #1667: the columns this file gives a matched row that the person can't read there. One they can't change either
 *  refuses the row whatever it holds: saying nothing only for the stored value would give it away. */
async function columnsNotSeen(person: string, meta: TableMeta, values: Record<string, unknown>, row: Resolution): Promise<string[]> {
  const reads = await permittedColumns(person, meta.name, 'read', row.created_by)
  const unseen = meta.columns.filter((c) => Object.hasOwn(values, c.column_name) && !includesColumn(reads, c))
  if (!unseen.length || await isSharedWith(person, meta.name, row.row_id!, 'read')) return []
  const changes = await isSharedWith(person, meta.name, row.row_id!, 'write') ? ALL_COLUMNS : await permittedColumns(person, meta.name, 'write', row.created_by)
  const refused = unseen.find((c) => !includesColumn(changes, c))
  if (refused) throw new AppError('PermissionError', `No write permission on column ${refused.column_name}`)
  return unseen.map((c) => c.column_name)
}

// UPS-R1 — the whole-request permission gate, extended from IMP-R10's: a
// run mixing inserts and updates checks both; own-rows scoping applies per
// matched row; any refusal refuses the request whole, before any write.
async function assertRunPermitted(
  user: string,
  table: string,
  resolutions: Resolution[],
): Promise<void> {
  if (resolutions.some((r) => r.action === 'insert'))
    await assertPermission(user, table, 'create')
  const updates = resolutions.filter((r) => r.action === 'update')
  if (updates.length) {
    // One scope read, then the per-row own-rows judgement against each
    // matched row's creator (assertDocPermission semantics, batched).
    const scope = await permissionScope(user, table, 'write')
    if (scope === 'all') return
    for (const u of updates)
      if (!(await isSharedWith(user, table, u.row_id!, 'write'))) await assertDocPermission(user, table, 'write', u.created_by!)
  }
}

const mayAddOrChange = async (person: string, table: string): Promise<boolean> =>
  await hasPermission(person, table, 'create') || await hasPermission(person, table, 'write')

// #145: resolveRows compares the trimmed text of the key (storedKey), so
// only an EXPRESSION index on exactly that expression serves the query — a
// plain column index would not. Once per process per (table, key); IF NOT EXISTS
// carries restarts. The hash suffix keeps long table/column names inside
// Postgres's 63-char identifier limit without truncation collisions.
const ensuredKeyIndexes = new Set<string>()

async function ensureKeyIndex(table: string, keyColumn: string): Promise<void> {
  if (keyColumn === ROW_KEY) return // the primary key already serves it
  const cacheKey = `${table}:${keyColumn}`
  if (ensuredKeyIndexes.has(cacheKey)) return
  const tbl = await tableRelation(table)
  const suffix = createHash('sha256').update(cacheKey).digest('hex').slice(0, 8)
  const idx = `${tbl}_${keyColumn}`.slice(0, 46) + `_${suffix}_ukidx`
  await sql.unsafe(`create index if not exists ${quoteIdent(idx)} on ${quoteRelation(tbl)} ((${storedKey(keyColumn)}))`)
  ensuredKeyIndexes.add(cacheKey)
}

function parseUpsertArgs(meta: TableMeta, args: Record<string, unknown>): UpsertArgs | null {
  const key = args.key_column
  if (key == null || key === '') {
    if (args.empty_cells != null)
      throw new AppError('ValidationError', 'empty_cells requires key_column')
    return null
  }
  if (typeof key !== 'string')
    throw new AppError('ValidationError', 'key_column must be a column name')
  if (key !== ROW_KEY && !meta.columns.some((c) => c.column_name === key))
    throw new AppError('ValidationError', `${meta.name} has no column ${key} to match on`)
  const emptyCells = args.empty_cells ?? 'keep'
  if (emptyCells !== 'keep' && emptyCells !== 'clear')
    throw new AppError('ValidationError', "empty_cells must be 'keep' or 'clear'")
  let columns: string[] | null = null
  if (args.columns != null) {
    if (!Array.isArray(args.columns) || args.columns.some((c) => typeof c !== 'string'))
      throw new AppError('ValidationError', 'columns must be an array of column names')
    for (const c of args.columns as string[])
      if (c !== ROW_KEY && !meta.columns.some((mc) => mc.column_name === c))
        throw new AppError('ValidationError', `${meta.name} has no column ${c}`)
    columns = args.columns as string[]
  }
  if (emptyCells === 'clear' && !columns)
    throw new AppError(
      'ValidationError',
      "empty_cells: 'clear' requires columns (the mapped columns the clearing applies to)",
    )
  return { keyColumn: key, emptyCells, columns }
}

// UPS-R3 — what an update touches: only mapped columns change. With the
// per-run choice 'clear', a mapped column ABSENT from the row is the file
// saying "this cell is empty" — send an explicit null so the update clears
// it. With 'keep' (the default) absence stays absence: the stored value
// survives. Row identity never changes: the update is addressed to the
// matched name, and a mapped id differing from it fails the row instead of
// renaming anything.
function updateValues(
  row: Record<string, unknown>,
  upsert: UpsertArgs,
  matched: Resolution,
): Record<string, unknown> {
  const values: Record<string, unknown> = { ...row }
  if (upsert.emptyCells === 'clear')
    for (const col of upsert.columns!)
      if (col !== ROW_KEY && col !== upsert.keyColumn && !Object.hasOwn(values, col)) values[col] = null
  values[ROW_KEY] = matched.row_id
  // The optimistic-concurrency stamp updateDoc demands; saveDoc normalizes it.
  values.updated_at = matched.updated_at
  return values
}

registerCollectionAction('import', {
  effect: 'write',
  description:
    'Bulk-insert rows ({ rows: [...] }); returns { inserted, failed, run_id }, ' +
    'the run_id from context or a new one, which import-revert undoes. ' +
    'With key_column, upserts: rows matching an existing value update it ' +
    "({ updated, inserted, failed, run_id }); empty_cells 'keep'|'clear' picks what " +
    'an empty mapped cell does to a matched row. ' +
    'With dry_run: true, reports per-row actions and writes nothing.',
  handler: async (context) => {
    const result = await importRows(context)
    if (!context.args.dry_run && 'changed' in result) {
      const { changed, unchanged, ...response } = result
      return response
    }
    return result
  },
})

interface ImportOptions {
  skipUnchanged?: boolean
  /** A copy the server runs itself: it matches every row and column, whoever it runs as. */
  everyRow?: boolean
}

// Only trusted server callers supply managedColumns or options. The
// registered HTTP handler above deliberately forwards context alone, never
// caller args here. #971: skipUnchanged leaves a row that would change nothing
// unsaved, so it runs no automations and its last-updated time stays.
export async function importRows({ table, args, user }: CollectionActionContext, managedColumns: readonly string[] = [], opts: ImportOptions = {}) {
    const rows = args.rows
    if (!Array.isArray(rows) || rows.length === 0)
      throw new AppError('ValidationError', 'Expected { rows: [...] } with at least one row')
    if (rows.length > MAX_ROWS)
      throw new AppError('ValidationError', `Import is capped at ${MAX_ROWS} rows per request`)

    const meta = await getMeta(table)
    if (meta.kind !== 'table')
      throw new AppError('ValidationError', `Cannot import into a ${meta.kind} Table`)
    // EDS: bulk import is not supported on source-bound Tables yet — refused
    // here for the real run and the dry run alike, rather than fanning 10k
    // row-by-row writes at a foreign store.
    if (meta.data_source)
      throw new AppError(
        'ValidationError',
        `${table} is bound to data source ${meta.data_source}; bulk import is not supported on bound Tables yet`,
      )

    if (args.analyze_keys != null && typeof args.analyze_keys !== 'boolean')
      throw new AppError('ValidationError', 'analyze_keys must be a boolean')
    if (args.count_rows_there != null && typeof args.count_rows_there !== 'boolean')
      throw new AppError('ValidationError', 'count_rows_there must be a boolean')
    // Analysis must return before upsert setup: no index, save or Import Log.
    // It writes nothing, so its per-row permission checks share one read of
    // the caller's roles and grants (#1042).
    if (args.analyze_keys) {
      return withStablePermissionReads(async () => {
        if (!Array.isArray(args.columns) || args.columns.some((c) => typeof c !== 'string'))
          throw new AppError('ValidationError', 'columns must be an array of column names')
        const columns = [...new Set(args.columns as string[])]
        for (const column of columns)
          if (column !== ROW_KEY && !meta.columns.some((c) => c.column_name === column))
            throw new AppError('ValidationError', `${meta.name} has no column ${column}`)
        const readColumns = await permittedColumns(user.row_id, table, 'read')
        // A Column read only on the caller's own rows, beside rows read in
        // full, is never offered: whether a guess matched a hidden value would
        // otherwise show in the answer.
        const readEverywhere = await permittedColumns(user.row_id, table, 'read', '')
        const ownRowsOnly = (await permissionScope(user.row_id, table, 'read')) === 'own_rows'
        const writeColumns = await permittedColumns(user.row_id, table, 'write')
        // The row key is not a metadata Column: any grant of the action reaches it.
        const reaches = (selection: ReadonlySet<string>, definition: (typeof meta.columns)[number] | undefined) =>
          definition ? includesColumn(selection, definition) : selection.size > 0
        const readable: TableMeta['columns'] = []
        const key_candidates: { column: string; matched: number; complete: boolean; can_match: boolean }[] = []
        for (const column of columns) {
          const definition = meta.columns.find((c) => c.column_name === column)
          if (definition && (definition.read_only || ['Section Break', 'Column Break', 'Sub-table'].includes(definition.column_type))) continue
          if (!reaches(readColumns, definition)) continue
          if (!ownRowsOnly && !reaches(readEverywhere, definition)) continue
          if (definition) readable.push(definition)
          const matches = await resolveRows(meta, rows, column, user.row_id)
          // A single blank, duplicate or ambiguous key invalidates the column.
          if (matches.some((r) => r.action === 'fail')) continue
          // Readable overlap still matters to an append-only caller. Whether
          // this key can authorize an upsert is a separate permission fact.
          const can_match = reaches(writeColumns, definition)
            && await orWhenRefused(async () => { await assertRunPermitted(user.row_id, table, matches); return true }, () => false, ['PermissionError'])
          const matched = matches.filter((r) => r.action === 'update').length
          key_candidates.push({ column, matched, complete: matched === rows.length, can_match })
        }
        const file = importedFile(args.file)
        // #1759: only a question to ask first, so an import goes on without its answer.
        const before = file && await broughtBefore(user.row_id, meta, file).catch(() => undefined)
        const unique = columns.filter((c) => c === ROW_KEY || meta.columns.some((d) => d.column_name === c && d.unique))
        return { key_candidates, ...(before ? { before: { ...before, unique } } : {}), ...(args.count_rows_there ? { rows_there: await countRowsThere(meta, rows, readable, user.row_id) } : {}) }
      })
    }

    // #1074: a run into a Table someone made reads each person-and-Table
    // fact once, not once a row: its saves cannot change those facts.
    const run = () => runImport(meta, rows, { table, args, user } as CollectionActionContext, managedColumns, opts)
    return writesNoRememberedFacts(meta) ? withStablePermissionReads(run) : run()
}

async function runImport(meta: TableMeta, rows: unknown[], { table, args, user }: CollectionActionContext, managedColumns: readonly string[], opts: ImportOptions) {
    const upsert = parseUpsertArgs(meta, args)
    // #145 (ruled 2026-08-11): the match key gets its index the first time a
    // REAL keyed run uses it — before resolution, so even this request's
    // lookup is served. Rehearsals create nothing (IMP-I3's spirit covers
    // the catalog too).
    const person = opts.everyRow ? null : user.row_id
    if (upsert && person !== null) await assertMayMatchOn(person, meta, upsert.keyColumn)
    if (upsert && !args.dry_run) await ensureKeyIndex(table, upsert.keyColumn)
    const resolutions = upsert ? await resolveRows(meta, rows, upsert.keyColumn, person) : null
    // #1667: a check says which rows the person may not add or change, as long as they may do either; the import
    // refuses the whole request for one of them.
    if (resolutions && !(args.dry_run && await mayAddOrChange(user.row_id, table))) {
      // Someone with neither right may still change a row shared with them; a file that reaches no row reaches no share.
      if (args.dry_run && resolutions.every((r) => r.action === 'fail')) await assertPermission(user.row_id, table, 'create')
      await assertRunPermitted(user.row_id, table, resolutions)
    }

    // IMP-007: dry run — same gates, schema-level validation of every row
    // (types, reqd, choices, name rules, existing-name conflicts), zero
    // writes. Automation triggers don't run, so a trigger can still reject
    // individual rows at real import time. With key_column the report is
    // action-aware (UPS-R1): per-row update / insert / fail, still no writes.
    if (args.dry_run) {
      if (!resolutions) await assertPermission(user.row_id, table, 'create')
      const failed: FailedRow[] = []
      const actions: RowAction[] = []
      let fieldsUpdated = 0
      let fieldsKept = 0
      let fieldsUnseen = 0
      let changed = 0
      let unchanged = 0
      let rowsKept = 0
      let conflicts = 0
      const seenNames = new Set<string>()
      for (const [index, row] of rows.entries()) {
        if (typeof row !== 'object' || row === null || Array.isArray(row)) {
          failed.push({ index, message: 'row must be an object' })
          actions.push('fail')
          continue
        }
        const resolution = resolutions?.[index]
        if (resolution && resolution.action === 'fail') {
          failed.push({ index, message: resolution.message! })
          actions.push('fail')
          continue
        }
        try {
          if (resolution) await orWhenRefused(() => assertRunPermitted(user.row_id, table, [resolution]), () => {
            throw new AppError('PermissionError', resolution.action === 'update' ? 'You may not change the row this matches' : 'This matches no row, and you may not add one')
          }, ['PermissionError'])
          if (resolution?.action === 'update') {
            // The matched name is the row's identity for this run; validate
            // the mapped values as the update they will become. The insert
            // checks (name conflicts, reqd columns) do not apply.
            checkRowForUpdate(meta, row as Record<string, unknown>, resolution, upsert!)
            const given = updateValues(row as Record<string, unknown>, upsert!, resolution)
            // The rehearsal compares with what is stored, as the real import does; only counts leave here. A value
            // the person can't read is never compared: it counts as a change, whatever is stored (#1667).
            const unseen = person === null ? [] : await columnsNotSeen(person, meta, given, resolution)
            const current = await getDoc(table, resolution.row_id!)
            const plan = await planImport(meta, current, Object.fromEntries(Object.entries(given).filter(([c]) => !unseen.includes(c))), user.row_id)
            const planned = { ...plan.values, ...Object.fromEntries(unseen.map((c) => [c, given[c]])) }
            // A value kept as someone's correction is not written, so only the planned values are checked.
            await checkLinksForUpdate(meta, planned, user.row_id, current)
            // The changed row must stay among the rows the person may reach, unless it is shared with them to change.
            if (!(await isSharedWith(user.row_id, table, resolution.row_id!, 'write')))
              await assertUserPermissions(user.row_id, meta, { ...current, ...planned }, 'given')
            fieldsUpdated += plan.fields_updated + unseen.length
            fieldsUnseen += unseen.length
            fieldsKept += plan.fields_kept
            if (plan.fields_updated + unseen.length > 0) changed++
            else unchanged++
            if (plan.fields_kept > 0) rowsKept++
            conflicts += plan.conflicts.length
            actions.push('update')
            continue
          }
          const name = await checkRowForInsert(meta, row as Record<string, unknown>, user.row_id)
          if (name && seenNames.has(name))
            throw new AppError('ConflictError', `Duplicate name ${name} within the import`)
          if (name) seenNames.add(name)
          actions.push('insert')
        } catch (err) {
          failed.push({
            index,
            message: errorMessage(err),
            ...(err instanceof AppError && err.fields ? { fields: err.fields } : {}),
            ...(err instanceof AppError && err.type === 'PermissionError' ? { forbidden: true as const } : {}),
          })
          actions.push('fail')
        }
      }
      if (!resolutions) return { dry_run: true, valid: rows.length - failed.length, failed, changed: 0, unchanged: 0, rows_kept: 0, conflicts: 0, fields_updated: 0, fields_kept: 0, fields_unseen: 0, tracks_changes: meta.track_changes }
      return {
        dry_run: true,
        valid: rows.length - failed.length,
        updated: actions.filter((a) => a === 'update').length,
        // #859: matched rows that are retired; the import updates them and
        // they stay retired.
        retired: resolutions.filter((r, i) => actions[i] === 'update' && r.retired).length,
        inserted: actions.filter((a) => a === 'insert').length,
        failed,
        actions,
        changed,
        unchanged,
        rows_kept: rowsKept,
        conflicts,
        fields_updated: fieldsUpdated,
        fields_kept: fieldsKept,
        fields_unseen: fieldsUnseen,
        tracks_changes: meta.track_changes,
      }
    }

    const context = typeof args.context === 'object' && args.context !== null ? args.context as Record<string, unknown> : {}
    const runId = typeof context.run_id === 'string' && context.run_id ? context.run_id.slice(0, 140) : randomUUID()
    let inserted = 0
    let updated = 0
    let changed = 0
    const failed: FailedRow[] = []
    // RVT-R1 (spec 0005): record every row this part writes — id, action,
    // and the updated_at stamp the write left — so the run is revertable.
    const touched: TouchedRow[] = []
    // #1667: one transaction for the request, so a row the person may not add or change refuses all of it: the rows
    // before it are not left behind. A row refused for its own values fails alone, as ever.
    await actionTransaction(async () => {
      // Only a keyed run skips, so it has resolutions.
      const unchanged = opts.skipUnchanged
        ? await observeUnchangedRows(meta, rows.flatMap((row, index) => resolutions![index].action === 'update'
          ? [{ row_id: resolutions![index].row_id!, values: updateValues(row as Record<string, unknown>, upsert!, resolutions![index]) }]
          : []), user.row_id, runId)
        : new Set<string>()
      for (const [index, row] of rows.entries()) {
        if (typeof row !== 'object' || row === null || Array.isArray(row)) {
          failed.push({ index, message: 'row must be an object' })
          continue
        }
        const resolution = resolutions?.[index]
        if (resolution && resolution.action === 'fail') {
          failed.push({ index, message: resolution.message! })
          continue
        }
        try {
          if (resolution?.action === 'update') {
            const record = row as Record<string, unknown>
            // Validate the incoming payload before protected fields are removed,
            // exactly as the check step does. A conflict cannot legitimize bad data.
            checkRowForUpdate(meta, record, resolution, upsert!)
            if (person !== null) await columnsNotSeen(person, meta, updateValues(record, upsert!, resolution), resolution)
            if (unchanged.has(resolution.row_id!)) {
              updated++
              touched.push({ row_id: resolution.row_id!, action: 'updated', stamp: stampOf(resolution.updated_at) })
              continue
            }
            const { saved, version, changed: rowChanged } = await saveImportedRow(meta, updateValues(record, upsert!, resolution), user.row_id, runId, true, managedColumns)
            updated++
            if (rowChanged) changed++
            touched.push({ row_id: String(saved.row_id), action: 'updated', stamp: stampOf(saved.updated_at), ...(version ? { version } : {}) })
          } else {
            const { saved } = await saveImportedRow(meta, row as Record<string, unknown>, user.row_id, runId, false, managedColumns)
            inserted++
            touched.push({
              row_id: String(saved[ROW_KEY]),
              action: 'inserted',
              stamp: stampOf(saved.updated_at),
            })
          }
        } catch (err) {
          if (err instanceof AppError && err.type === 'PermissionError') throw err
          failed.push({
            index,
            message: errorMessage(err),
            ...(err instanceof AppError && err.fields ? { fields: err.fields } : {}),
          })
        }
      }
      // A hook on a row saved above may have written a row already judged
      // unchanged: as its own save would have, that row fails on its old stamp.
      if (unchanged.size && (inserted || updated > unchanged.size)) {
        const after = new Map((await sql`select ${sql(meta.row_key)} as row_id, updated_at from ${sql(await tableRelation(table))} where ${sql(meta.row_key)} = any(${[...unchanged]})`).map(r => [String(r.row_id), stampOf(r.updated_at)]))
        for (const [index, resolution] of resolutions!.entries())
          if (resolution.action === 'update' && unchanged.has(resolution.row_id!) && after.get(resolution.row_id!) !== stampOf(resolution.updated_at))
            failed.push({ index, message: 'The row changed while this import ran' })
      }
    })
    await writeImportLog(table, user.row_id, { inserted, updated, upsert }, failed, { ...context, run_id: runId }, touched)
    // #687: every writing run names its run ID, so the caller can undo it.
    if (!upsert) return { inserted, failed, run_id: runId }
    return { updated, changed, unchanged: updated - changed, inserted, failed, run_id: runId }
}

// RVT-R1: the record of one written row. `version` names the version row an
// update produced (its before-values are the revert's restore source); an
// insert has none, and a no-op update deliberately records none.
export interface TouchedRow {
  row_id: string
  action: 'updated' | 'inserted'
  stamp: string
  version?: string
}

const stampOf = (v: unknown): string =>
  v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString()

// The dry-run counterpart of an upsert update: validate the mapped values
// the way the update will (partial schema — reqd columns may stay untouched
// on the matched row), including what 'clear' will null out. Throws AppError
// on the first problem, mirroring checkRowForInsert.
function checkRowForUpdate(
  meta: TableMeta,
  row: Record<string, unknown>,
  resolution: Resolution,
  upsert: UpsertArgs,
): void {
  const record = updateValues(row, upsert, resolution)
  if (
    upsert.keyColumn !== ROW_KEY &&
    row.row_id != null &&
    String(row.row_id).trim() !== '' &&
    String(row.row_id).trim() !== resolution.row_id
  )
    throw new AppError(
      'ValidationError',
      `row maps Row ID ${String(row.row_id).trim()} but matches ${resolution.row_id}; an upsert cannot change a row's id`,
    )
  validateRowForUpdate(meta, record)
}

// IMP-011: one Import Log row per :import request, whatever the caller —
// the wizard passes file/sheet/chunk context, a plain API import logs bare
// counts. The log is system-written (#432): it goes through the trusted
// saveSystemRow, and the importer needs no grant on Import Log itself.
// Best-effort — a logging failure (e.g. a database mid-upgrade without 0056)
// never breaks the import that happened.
// UPS-R5: a keyed run also records its key_column and empty_cells choice —
// that stored pair is what the wizard later offers back as the visible
// "as last time" suggestion. A run with no key stores nothing (nulls).
export async function writeImportLog(
  table: string,
  user: string,
  counts: { inserted: number; updated: number; upsert: UpsertArgs | null },
  failed: FailedRow[],
  context: unknown,
  touched: TouchedRow[],
): Promise<void> {
  const ctx = (typeof context === 'object' && context !== null ? context : {}) as Record<
    string,
    unknown
  >
  const str = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 140) : undefined)
  const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : undefined)
  await saveSystemRow(
    'Import Log',
    {
      ref_table: table,
      inserted: counts.inserted,
      updated: counts.updated,
      failed: failed.length,
      error_summary: failed.length
        ? failed
            .slice(0, LOG_ERROR_SAMPLE)
            .map((f) => `#${f.index}: ${f.message}`)
            .join('\n') +
          (failed.length > LOG_ERROR_SAMPLE ? `\n… and ${failed.length - LOG_ERROR_SAMPLE} more` : '')
        : undefined,
      key_column: counts.upsert?.keyColumn,
      empty_cells: counts.upsert ? counts.upsert.emptyCells : undefined,
      file_name: str(ctx.file_name),
      sheet_name: str(ctx.sheet_name),
      table_created: ctx.table_created === true,
      part: int(ctx.part),
      parts: int(ctx.parts),
      // RVT-R1: the run identity (wizard-minted, shared across parts) and
      // this part's written rows. A run the caller names no run_id for gets one,
      // returned with the result (#687).
      run_id: str(ctx.run_id),
      // #206: the file-import all of this run's targets belong to.
      batch_id: str(ctx.batch_id),
      // #1759: what the same file is recognised by under another name.
      fingerprint: str(ctx.fingerprint),
      touched: touched.length ? touched : undefined,
    },
    user,
  ).catch(() => {})
}
