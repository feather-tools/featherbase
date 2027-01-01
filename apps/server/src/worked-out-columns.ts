// #2001: Lookup and Count columns. Both are worked out from another Table each time a row is read, by one scalar
// subquery in the read's own statement: nothing is stored, so neither is ever stale and no job recalculates one.
//
// A Lookup shows `lookup_column` of the row this Table's Reference column `lookup_reference` points at.
// A Count is how many rows of `count_table` point at the row through its Reference column `count_reference`, those
// matching `count_filters` when it has any.
//
// Access: the other Table is read as the viewer, by the scoped read every list uses (scopedWhere), so its Table
// right, column tiers, own-rows columns, row rules and Data Scopes all decide what is worked out, with no second copy
// of any of them. Whatever that read refuses makes the value empty: never a refusal (the list must still open) and,
// for a Count, never 0, which would be a fact about rows the viewer may not read.
import { WORKED_OUT_COLUMN_TYPES, isWorkedOutColumn, type WorkedOutKind } from 'shared'
import { sql } from './db'
import { AppError } from './errors'
import { getMeta, type ColumnDef, type TableMeta } from './meta'
import { hasPermission, includesColumn, permittedColumns } from './permissions'
import { hideRetired, scopedWhere, type Filter } from './query'
import { isSensitiveColumn } from './sensitive-columns'
import { linkBase, storedTable } from './views'

type Fragment = ReturnType<typeof sql>

// ------------------------------------------------------------ what one must name

/** The column types a Lookup cannot show: they hold no value of their own. */
const NOTHING_TO_SHOW = new Set(['Sub-table', 'Section Break', 'Column Break'])
/** The filters a Count takes: the list's own, by plain values. */
const COUNT_FILTER_OPERATORS = ['=', '!=', '>', '<', '>=', '<=', 'like', 'not like', 'in', 'not in', 'is blank', 'is not blank']
/** The columns every row has, which a Count may filter by. */
const ROW_COLUMNS = ['row_id', 'created_by', 'updated_by', 'created_at', 'updated_at', 'status']

export interface ShapeColumn {
  column_name: string
  column_type: string
  reference_table?: string | null
  reference_base?: string | null
  table_column?: string | null
  lookup_reference?: string | null
  lookup_column?: string | null
  count_table?: string | null
  count_reference?: string | null
  count_filters?: unknown
  reqd?: boolean | null
  unique?: boolean | null
  default_value?: string | null
}
/** As much of a Table as a Lookup or a Count on another Table is judged by. */
export interface TableShape {
  name: string
  kind?: string | null
  data_source?: string | null
  columns: ShapeColumn[]
}
/** Another Table, as the judge knows it: its shape, 'missing' when there is none of that name, or 'unknown' when that
 *  cannot be told from here (a Table being made alongside, or another app's whose files are not at hand). */
export type OtherTable = (name: string) => TableShape | 'missing' | 'unknown'

const LOOKUP_NAMES = 'A Lookup column names a Reference column of this Table (lookup_reference) and a column of the Table it points at (lookup_column)'
const COUNT_NAMES = 'A Count column names a Table (count_table) and a Reference column of it that points here (count_reference)'

/**
 * What is wrong with a Table's Lookup and Count columns, by column name; none when nothing is. The one judge: saving a
 * Table asks it with the Tables in the database, and `featherbase validate` with the Tables in the apps' files.
 */
export function workedOutProblems(table: TableShape, other: OtherTable): Record<string, string> {
  const problems: Record<string, string> = {}
  const known = (name: string) => (name === table.name ? table : other(name))
  for (const column of table.columns) {
    const problem = columnProblem(table, column, known)
    if (problem) problems[column.column_name] = problem
  }
  return problems
}

function columnProblem(table: TableShape, column: ShapeColumn, known: OtherTable): string | null {
  const isLookup = column.column_type === 'Lookup'
  const isCount = column.column_type === 'Count'
  if (!isLookup && (column.lookup_reference || column.lookup_column)) return 'Only a Lookup column names lookup_reference and lookup_column'
  if (!isCount && (column.count_table || column.count_reference || column.count_filters != null)) return 'Only a Count column names count_table, count_reference and count_filters'
  if (!isLookup && !isCount) return null
  if (column.reqd || column.unique || column.default_value != null)
    return `${column.column_name} is worked out, so it cannot be required, unique or have a default`
  if ((table.kind ?? 'table') !== 'table' || table.data_source)
    return `A ${column.column_type} column is not supported on a Sub-table, a Settings Table or a Table connected to a data source`
  return isLookup ? lookupProblem(table, column, known) : countProblem(table, column, known)
}

function lookupProblem(table: TableShape, column: ShapeColumn, known: OtherTable): string | null {
  if (!column.lookup_reference || !column.lookup_column) return LOOKUP_NAMES
  const reference = table.columns.find((c) => c.column_name === column.lookup_reference)
  if (!reference || reference.column_type !== 'Reference') return `${column.lookup_reference} is not a Reference column of ${table.name}`
  if (!reference.reference_table || reference.table_column)
    return `${column.lookup_reference} points at a row of any Table; a Lookup needs a Reference to one Table`
  const target = known(reference.reference_table)
  // A Reference to a Table that is not there is the Reference's own problem, said once, by its own check.
  if (target === 'missing' || target === 'unknown') return null
  if (target.data_source) return `${target.name} is connected to a data source; a Lookup cannot show its columns`
  const shown = target.columns.find((c) => c.column_name === column.lookup_column)
  if (!shown) return `${target.name} has no column ${column.lookup_column}`
  if (isWorkedOutColumn(shown)) return `${shown.column_name} of ${target.name} is itself a ${shown.column_type}: a Lookup shows a stored column, one step away`
  if (NOTHING_TO_SHOW.has(shown.column_type) || isSensitiveColumn(shown.column_name)) return `${shown.column_name} of ${target.name} holds no value a Lookup can show`
  return null
}

function countProblem(table: TableShape, column: ShapeColumn, known: OtherTable): string | null {
  if (!column.count_table || !column.count_reference) return COUNT_NAMES
  const filters = column.count_filters ?? []
  if (!Array.isArray(filters) || !filters.every((f) => Array.isArray(f) && f.length === 3 && typeof f[0] === 'string' && typeof f[1] === 'string'))
    return 'count_filters is a list of [column, operator, value]'
  const plain = (filters as Filter[]).find(([, operator]) => !COUNT_FILTER_OPERATORS.includes(operator))
  if (plain) return `a Count filters by plain values: ${plain[1]} is not one of ${COUNT_FILTER_OPERATORS.join(', ')}`
  const counted = known(column.count_table)
  if (counted === 'missing') return `${column.count_table} does not exist`
  if (counted === 'unknown') return null
  if (counted.data_source || (counted.kind ?? 'table') === 'settings') return `${counted.name} is not a Table whose rows a Count can count`
  const reference = counted.columns.find((c) => c.column_name === column.count_reference)
  if (!reference || reference.column_type !== 'Reference' || reference.table_column
    || (reference.reference_table !== table.name && reference.reference_base !== table.name))
    return `${column.count_reference} of ${counted.name} is not a Reference to ${table.name}`
  for (const [name] of filters as Filter[]) {
    const filtered = counted.columns.find((c) => c.column_name === name)
    if (ROW_COLUMNS.includes(name)) continue
    if (!filtered || isWorkedOutColumn(filtered) || NOTHING_TO_SHOW.has(filtered.column_type) || isSensitiveColumn(name))
      return `${counted.name} has no column ${name} to filter by`
  }
  return filterValueProblem(counted, filters as Filter[])
}

/** What a value must be to be compared with a column of each type; any other type takes any plain value. */
// Each check is as strict as the database: a value it would refuse must never reach a query, on save or on read.
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !v.startsWith('0000') && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v)
const TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(?:Z|[+-](\d{2})(?::?(\d{2}))?)?$/
function isTime(v: string): boolean {
  const [, hour, minute, second = '0', zoneHour = '0', zoneMinute = '0'] = TIME.exec(v) ?? []
  return hour !== undefined && Number(hour) < 24 && Number(minute) < 60 && Number(second) < 60 && Number(zoneHour) < 15 && Number(zoneMinute) < 60
}
const FITS: Record<string, { words: string; fits: (value: unknown) => boolean }> = {
  Int: { words: 'a whole number', fits: (v) => (typeof v === 'number' ? Number.isSafeInteger(v) : typeof v === 'string' && /^-?\d{1,15}$/.test(v)) },
  Float: { words: 'a number', fits: (v) => (typeof v === 'number' ? Number.isFinite(v) && Math.abs(v) < 1e15 : typeof v === 'string' && /^-?\d{1,15}(\.\d{1,15})?$/.test(v)) },
  Check: { words: 'yes or no (true or false)', fits: (v) => typeof v === 'boolean' || v === 'true' || v === 'false' },
  Date: { words: 'a date (2026-03-31)', fits: (v) => typeof v === 'string' && isDay(v) },
  Datetime: { words: 'a date and time', fits: (v) => typeof v === 'string' && isDay(v.slice(0, 10)) && (v.length === 10 || (/[T ]/.test(v[10]!) && isTime(v.slice(11)))) },
}
FITS.Currency = FITS.Float!
const ROW_COLUMN_TYPES: Record<string, string> = { created_at: 'Datetime', updated_at: 'Datetime' }

/**
 * What is wrong with the values a Count filters by, or null: each must be one its column can be compared with. The
 * database would refuse the comparison, and since the Count is part of every read of its Table, no row would open.
 * Asked when the Count is saved, and again when it is worked out: a filter that stopped fitting (its column changed
 * type) makes the Count empty.
 */
function filterValueProblem(counted: TableShape, filters: Filter[]): string | null {
  for (const [name, operator, value] of filters) {
    if (operator === 'is blank' || operator === 'is not blank') continue
    const listed = operator === 'in' || operator === 'not in'
    if (listed && !Array.isArray(value)) return `${operator} takes a list of values`
    if ((operator === 'like' || operator === 'not like') && typeof value !== 'string') return `${operator} takes text`
    const type = ROW_COLUMN_TYPES[name] ?? counted.columns.find((c) => c.column_name === name)?.column_type ?? 'Data'
    const kind = FITS[type]
    for (const one of listed ? (value as unknown[]) : [value]) {
      const said = `${name} of ${counted.name} is ${kind?.words ?? 'a plain value'}, which ${JSON.stringify(one) ?? String(one)} is not`
      if (one === null && (operator === '=' || operator === '!=') && !listed) continue
      if (one === null || typeof one === 'object' || one === undefined) return said
      if (kind && !(operator.endsWith('like')) && !kind.fits(one)) return said
    }
  }
  return null
}

/** The other Tables a Table's Lookup and Count columns name. */
function namedTables(table: TableShape): string[] {
  const names = table.columns.flatMap((column) => {
    if (column.column_type === 'Count') return column.count_table ? [column.count_table] : []
    if (column.column_type !== 'Lookup') return []
    const reference = table.columns.find((c) => c.column_name === column.lookup_reference)
    return reference?.column_type === 'Reference' && reference.reference_table ? [reference.reference_table] : []
  })
  return [...new Set(names)].filter((name) => name !== table.name)
}

/**
 * Refuses a Table definition whose Lookup or Count names what is not in the database. Only `columns` are judged
 * against other Tables: an update passes the ones it adds or changes, so a Table is never locked by what happened to
 * another since. A Table being made `alongside` (an app's install) is not there yet to be judged; `featherbase
 * validate` judged it from the app's files.
 */
export async function assertWorkedOutColumnsExist(def: TableShape, columns: readonly ShapeColumn[], alongside: readonly string[] = []): Promise<void> {
  const judged = { ...def, columns: def.columns.filter((c) => !isWorkedOutColumn(c) || columns.some((j) => j.column_name === c.column_name)) }
  const shapes = new Map<string, TableShape | 'missing' | 'unknown'>()
  for (const name of namedTables(judged)) {
    const [found] = await sql`select name, kind, data_source, to_jsonb(d)->>'view_of' as view_of from table_def d where name = ${name}`
    if (!found) { shapes.set(name, alongside.includes(name) ? 'unknown' : 'missing'); continue }
    // A view's columns are its base's.
    const rows = await sql`select cd.*, to_jsonb(v)->>'view_of' as reference_base from column_def cd
      left join table_def v on v.name = cd.reference_table where cd.parent = ${found.view_of ?? name}`
    shapes.set(name, { name, kind: found.view_of ? 'table' : found.kind, data_source: found.data_source, columns: rows as unknown as ShapeColumn[] })
  }
  const problems = workedOutProblems(judged, (name) => shapes.get(name) ?? 'unknown')
  if (Object.keys(problems).length) throw new AppError('ValidationError', 'Invalid Table definition', problems)
}

// ------------------------------------------------------------ working one out

/** The base Table's side of a worked-out column: its row's value of a Reference column (null where the viewer may not
 *  read that column), and its row's id. In a list these are column expressions; on one row, the values themselves. */
export interface RowSide {
  reference: (column: ColumnDef) => Fragment | null
  rowId: Fragment
}

// The other Table's rows are read in an inner derived table and matched to the row one layer out. The layer's only
// name is "Lk" and its only columns are "K" and "V", which no Table or column can be named (their names in the
// database are lower case), so the row's own side always resolves to the row, even where a Table looks up or counts
// itself.
const K: Fragment = sql`"K"`
const V: Fragment = sql`"V"`
const LK: Fragment = sql`"Lk"`
const NO_VALUE: Fragment = sql`(select null::text)`
const NO_COUNT: Fragment = sql`(select null::int)`

/** Whether `column` is what names each row of `table`. */
const isTitleOf = (table: { title_column?: string | null }, column: { column_name: string }) => table.title_column === column.column_name

/** The other Table as the viewer reads it, or null where they may not (or it cannot be read here at all). Its own
 *  worked-out columns are left out: one hop only, and so two Tables that look each other up never loop. */
async function readAs(user: string, table: string, filters: Filter[]) {
  return scopedWhere(table, user, filters, 0, { hops: 0 }, { storedColumnsOnly: true })
    .catch((error: unknown) => (error instanceof AppError ? null : Promise.reject(error)))
}

/**
 * The SQL expression of one Lookup or Count column for `user`, boxed (a bare fragment is a thenable: awaiting it would
 * run it). A definition that no longer names what exists works out as empty, like one the viewer may not read.
 */
export async function workedOutExpression(meta: TableMeta, column: ColumnDef, user: string, row: RowSide): Promise<{ frag: Fragment }> {
  if (column.column_type === 'Lookup') {
    const reference = meta.columns.find((c) => c.column_name === column.lookup_reference && c.column_type === 'Reference' && c.reference_table && !c.table_column)
    const pointed = reference && row.reference(reference)
    if (!reference || !pointed || !column.lookup_column) return { frag: NO_VALUE }
    // #1021: a Reference to a view holds its base's rows, and still shows one that has left the view.
    const target = await readAs(user, linkBase(reference)!, [])
    const shown = target?.meta.columns.find((c) => c.column_name === column.lookup_column)
    if (!target || !shown || !target.cols.has(shown.column_name)) return { frag: NO_VALUE }
    // The linked row's title is that row, shown by name: the Lookup holds its id, and is drawn as a link to it.
    const value = isTitleOf(target.meta, shown) ? sql`${sql(target.meta.row_key)}` : target.readExpression(shown.column_name)
    return { frag: sql`(select ${LK}.${V} from (select ${sql(target.meta.row_key)} as ${K}, ${value} as ${V}
      from ${sql(target.table)} where ${target.where}) ${LK} where ${LK}.${K} = ${pointed})` }
  }
  if (!column.count_table || !column.count_reference) return { frag: NO_COUNT }
  const countedMeta = await getMeta(await storedTable(column.count_table)).catch((error: unknown) => (error instanceof AppError ? null : Promise.reject(error)))
  if (!countedMeta || filterValueProblem(countedMeta, (column.count_filters ?? []) as Filter[])) return { frag: NO_COUNT }
  // As a list of those rows would: retired ones are left out.
  const counted = await readAs(user, column.count_table, hideRetired(countedMeta, (column.count_filters ?? []) as Filter[]))
  const reference = counted?.meta.columns.find((c) => c.column_name === column.count_reference && c.column_type === 'Reference' && !c.table_column)
  if (!counted || !reference || linkBase(reference) !== meta.name || !counted.cols.has(reference.column_name)) return { frag: NO_COUNT }
  return { frag: sql`(select count(*)::int from (select ${counted.readExpression(reference.column_name)} as ${K}
    from ${sql(counted.table)} where ${counted.where}) ${LK} where ${LK}.${K} = ${row.rowId})` }
}

/**
 * One row's Lookup and Count values for `user`, for the row's own page. `row` is the row as this reader already reads
 * it: a Reference column they do not read is not in it, and what it leads to is empty. A row opened through a share
 * is read whole, but the other Table is still read with the reader's own rights.
 */
export async function workedOutValues(meta: TableMeta, columns: readonly ColumnDef[], row: Record<string, unknown>, user: string): Promise<Record<string, unknown>> {
  if (!columns.length) return {}
  const side: RowSide = {
    reference: (reference) => {
      const value = Object.hasOwn(row, reference.column_name) ? row[reference.column_name] : null
      return value == null || value === '' ? null : sql`${String(value)}`
    },
    rowId: sql`${String(row.row_id)}`,
  }
  let selection: Fragment | null = null
  for (const [i, column] of columns.entries()) {
    const { frag } = await workedOutExpression(meta, column, user, side)
    selection = selection ? sql`${selection}, ${frag} as ${sql(`w${i}`)}` : sql`${frag} as ${sql(`w${i}`)}`
  }
  const [values] = await sql`select ${selection!}`
  return Object.fromEntries(columns.map((column, i) => [column.column_name, values[`w${i}`]]))
}

// ------------------------------------------------------------ how one is drawn

/** A column of a Table's description. A Lookup or a Count carries `worked_out`, and the type it is drawn as. */
export type DescribedColumn = ColumnDef & { worked_out?: WorkedOutKind }

/**
 * A Table's columns as its description gives them to `user`: what every list, form and agent draws from. A Lookup is
 * given as the column it shows (its type, its choices, the Table it points at), read-only, so each screen draws it as
 * it draws that column, with nothing of its own to learn; a Count as a whole number. `worked_out` says which it is. To
 * someone who may not read the other Table a Lookup is plain text, which is empty for them anyway: they are told
 * nothing of that Table's columns.
 */
export async function columnsAsDrawn(meta: TableMeta, user: string): Promise<DescribedColumn[]> {
  const drawn: DescribedColumn[] = []
  for (const column of meta.columns) {
    if (column.column_type === 'Count') drawn.push({ ...column, column_type: 'Int', read_only: true, worked_out: 'Count' })
    else if (column.column_type === 'Lookup') drawn.push({ ...column, ...await shownColumn(meta, column, user), read_only: true, worked_out: 'Lookup' })
    else drawn.push(column)
  }
  return drawn
}

async function shownColumn(meta: TableMeta, column: ColumnDef, user: string): Promise<Partial<ColumnDef>> {
  const plain = { column_type: 'Data' as const }
  const reference = meta.columns.find((c) => c.column_name === column.lookup_reference && c.column_type === 'Reference' && c.reference_table && !c.table_column)
  if (!reference) return plain
  const target = await getMeta(linkBase(reference)!).catch((error: unknown) => (error instanceof AppError ? null : Promise.reject(error)))
  const shown = target?.columns.find((c) => c.column_name === column.lookup_column)
  if (!target || !shown || isWorkedOutColumn(shown) || NOTHING_TO_SHOW.has(shown.column_type) || isSensitiveColumn(shown.column_name)) return plain
  if (!(await hasPermission(user, target.name, 'read')) || !includesColumn(await permittedColumns(user, target.name, 'read'), shown)) return plain
  // Every record shown is a link: a Lookup of the title column is the linked row, drawn as the Reference is.
  if (isTitleOf(target, shown))
    return { column_type: 'Reference', reference_table: reference.reference_table, ...(reference.reference_base ? { reference_base: reference.reference_base } : {}) }
  // A Reference whose Table is chosen per row shows its row's id, as text.
  if (shown.column_type === 'Reference' && (shown.table_column || !shown.reference_table)) return plain
  return {
    column_type: shown.column_type, choices: shown.choices, choice_labels: shown.choice_labels ?? null,
    reference_table: shown.reference_table, ...(shown.reference_base ? { reference_base: shown.reference_base } : {}),
  }
}

/**
 * A column as its Table's definition stores it, from one a description gave (`columnsAsDrawn`): a Table's settings
 * read the description, change one thing and send every column back. Whatever else names a type is left as it is.
 */
export function asDefined<C extends Record<string, unknown>>(column: C): C {
  const kind = typeof column.worked_out === 'string' && (WORKED_OUT_COLUMN_TYPES as readonly string[]).includes(column.worked_out) ? column.worked_out : null
  if (!kind) return column
  const { worked_out: _drawn, reference_base: _base, ...stored } = column
  return { ...stored, column_type: kind, choices: null, choice_labels: null, reference_table: null } as unknown as C
}
