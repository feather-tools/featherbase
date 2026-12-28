// #1667: a Table's past imports for a page to list, and one of them opened. The undo is ':import-revert'.
import { registerCollectionAction } from '../actions'
import { AppError } from '../errors'
import { broughtBefore, broughtRows, importedFile } from '../import-before'
import { describeRun, listRuns, runParts } from '../import-runs'
import { getMeta, type TableMeta } from '../meta'
import { hasPermission, hasSharedRow } from '../permissions'

/** Rows named at once when an import is opened. */
const ROWS_SHOWN = 100
const MOST_RUNS = 100

async function openTo(person: string, table: string): Promise<TableMeta> {
  for (const action of ['read', 'create', 'write'] as const) if (await hasPermission(person, table, action)) return getMeta(table)
  if (await hasSharedRow(person, table)) return getMeta(table)
  throw new AppError('PermissionError', `No read permission on ${table}`)
}

registerCollectionAction('import-runs', {
  effect: 'read',
  description: 'The past imports into this Table that the caller may see, newest first ({ limit }): their own, and everyone\'s where they may read import records. Counts are of rows they can read.',
  handler: async ({ table, args, user }) => {
    const limit = Number(args.limit ?? 5)
    if (!Number.isInteger(limit) || limit < 1) throw new AppError('ValidationError', 'limit must be a whole number of 1 or more')
    return listRuns(user.row_id, await openTo(user.row_id, table), Math.min(limit, MOST_RUNS))
  },
})

registerCollectionAction('import-run', {
  effect: 'read',
  description: 'One past import ({ run_id }): the rows it wrote that the caller can read, as they are now.',
  handler: async ({ table, args, user }) => {
    if (typeof args.run_id !== 'string' || !args.run_id) throw new AppError('ValidationError', 'Expected { run_id }')
    const meta = await openTo(user.row_id, table)
    const { run, rows } = await describeRun(user.row_id, meta, await runParts(user.row_id, table, args.run_id))
    return { run, rows: rows.slice(0, ROWS_SHOWN), more_rows: Math.max(0, rows.length - ROWS_SHOWN) }
  },
})

registerCollectionAction('import-before', {
  // Writes nothing: a POST for the size of what it is given.
  effect: 'write',
  description: 'Whether the caller already imported a file into this Table ({ file: { name, sheets: [{ name, fingerprint }] }, columns }); with { run_ids, rows }, whether any of these rows are among the ones those imports added.',
  handler: async ({ table, args, user }) => {
    const meta = await openTo(user.row_id, table)
    const columns = Array.isArray(args.columns) ? args.columns.filter((c): c is string => typeof c === 'string') : []
    if (Array.isArray(args.rows) && Array.isArray(args.run_ids))
      return broughtRows(user.row_id, meta, args.run_ids.map(String), args.rows, columns, Number(args.within_ms))
    const file = importedFile(args.file)
    if (!file) throw new AppError('ValidationError', 'Expected { file: { name, sheets: [{ name, fingerprint }] } }')
    return broughtBefore(user.row_id, meta, file, columns)
  },
})
