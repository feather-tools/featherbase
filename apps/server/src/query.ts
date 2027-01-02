import { placeCondition } from './place-scope'
import { sql } from './db'
import { AppError } from './errors'
import { permissionRefusal } from './refusals'
import { appOperation, orWhenAppUnavailable } from './app-lifecycle'
import { openFilePaths } from './file-columns'
import { ROW_KEY, getMeta, physicalRowKey, type TableMeta } from './meta'
import { RETIREMENT_COLUMNS, STANDARD_COLUMNS, canRetire, tableRelation } from './table-engine'
import { getScopeMap, includesColumn, isPrivileged, leastReachedRows, ownRowPeople, permissionGrants, permissionScope, permittedColumns, tableScope } from './permissions'
import { NOBODYS_ROW, ownRowsCondition, type StoredRow } from './own-rows'
import { SENSITIVE_COLUMNS } from './sensitive-columns'
import { ROW_ATTACHED_TABLES, SENSITIVE_HISTORY_TABLES, childColumns, seesEveryColumn } from './row-readers'
import { boundCountDocs, boundGetList, boundGroupCount, isBound } from './sources/dispatch'
import { mandatoryWhere, needsMandatoryRowRead } from './mandatory-access'
import { MAX_RELATED_DEPTH, MOTHERDUCK_ACCOUNT, RELATED_OPS, TAGGED } from 'shared'
import { MAX_RELATED_HOPS, parseRelatedSpec, type Filter } from './related-filter'
import { linksTo } from './any-table-link'
import { hasWord } from './tags-in-use'
import { linkBase, resolveView, storedTable, viewCondition } from './views'
import { WORKED_OUT_COLUMN_TYPES, isWorkedOutColumn } from 'shared'
import { workedOutExpression } from './worked-out-columns'

export type { Filter } from './related-filter'

interface ListArgs {
  filters?: Filter[]
  fields?: string[]
  order_by?: string
  limit_start?: number
  limit_page_length?: number
  /** #859: list retired rows too (they are left out by default). */
  with_retired?: boolean
}

// #859 (ADR 0019): the list reads leave retired rows out unless the request
// asks for them, with `with_retired` or by filtering on retired_at itself.
// Only the entry points apply it, never scopedWhere: a related filter, the
// check that a comment's row is readable and scope providers still see
// retired rows, so retiring a row never changes what anyone may reach.
export function hideRetired(meta: TableMeta, filters: Filter[], withRetired = false): Filter[] {
  if (withRetired || !canRetire(meta) || !Array.isArray(filters)) return filters
  if (filters.some((f) => Array.isArray(f) && f[0] === 'retired_at')) return filters
  return [...filters, ['retired_at', '=', null]]
}

// #1196: 'is blank' / 'is not blank' take no value: no value or empty text.
const OPS = ['=', '!=', '>', '<', '>=', '<=', 'like', 'not like', 'in', 'not in', 'is blank', 'is not blank', TAGGED, ...RELATED_OPS] as const
/** The list language's filter operators, for texts that describe it (#1083, /mcp). */
export const LIST_OPERATORS: readonly string[] = OPS

// NAV-002: the 'related' operator — the ONE relationship-shaped filter the
// list language understands. It constrains rows by a relationship to
// another table's (recursively filtered, permission-scoped) rows instead of
// by a literal value list, compiling to IN/EXISTS subqueries entirely
// server-side. Three shapes, exactly the relationships the metadata models:
//
//   [refCol, 'related', { table, filters }]
//     rows whose Reference column points at a matching target row
//   ['parent', 'related', { table, filters }]        (sub-table rows only)
//     child rows whose owning parent row matches
//   ['name', 'related', { via, column, table, filters }]
//     rows CONTAINING a sub-table row whose Reference column points at a
//     matching target row (the "which POs contain this Item" case)
//
// `filters` recurses (a pane chain is a related filter inside a related
// filter), capped at MAX_RELATED_DEPTH. Every level runs through the target
// table's own scopedWhere — read permission, own_rows narrowing, and Data
// Scopes all apply per hop, so a related filter can never let a caller
// observe the effect of rows they cannot read.
//
// #106 review: depth alone doesn't bound cost — each hop runs permission
// queries BEFORE any SQL executes, so a wide payload of sibling specs is
// amplification. MAX_RELATED_HOPS caps the TOTAL specs compiled per
// request, breadth and depth together.
// A Lookup or a Count is no stored column either: scopedWhere adds the ones its caller may read (#2001).
const NO_COLUMN_TYPES = new Set<string>(['Sub-table', 'Section Break', 'Column Break', ...WORKED_OUT_COLUMN_TYPES])
const NESTED_ROW_COLUMNS: ReadonlySet<string> = new Set(['parent', 'parenttype', 'parentfield'])

// PERM-006: the columns a caller may name in select/filter/order/group.
// Tier filtering used to apply on detail reads only (filterReadFields), so a
// basic-tier caller could still SELECT, filter or sort by a restricted
// column through the list API and read its values — list and detail
// disagreeing about the same permission. Passing the permitted tiers closes
// that for native and (via dispatch.ts) source-bound Tables alike.
function columnSet(meta: TableMeta, readable?: ReadonlySet<string>): Set<string> {
  // #1310: only nested rows are stored with their parent's columns.
  const cols = new Set<string>(meta.kind === 'sub_table' ? STANDARD_COLUMNS : STANDARD_COLUMNS.filter((c) => !NESTED_ROW_COLUMNS.has(c)))
  if (canRetire(meta)) for (const c of RETIREMENT_COLUMNS) cols.add(c)
  for (const f of meta.columns)
    if (
      !NO_COLUMN_TYPES.has(f.column_type) &&
      !SENSITIVE_COLUMNS.has(f.column_name) &&
      (!readable || includesColumn(readable, f))
    )
      cols.add(f.column_name)
  return cols
}

function assertColumn(cols: Set<string>, field: string, what: string) {
  if (!cols.has(field))
    throw new AppError('ValidationError', `Unknown ${what} field`, {
      [field]: `Unknown field ${field}`,
    })
}

// An address can carry any JSON: a value that is no text, number, true/false or empty (a list of them for
// in and not in) is the caller's mistake, said as one, not a failure of the read. Native and connected Tables alike.
export function assertPlainValue(field: string, op: string, value: unknown) {
  if (op === 'is blank' || op === 'is not blank') return
  const plain = (v: unknown) => v === null || v instanceof Date || ['string', 'number', 'bigint', 'boolean'].includes(typeof v)
  const ok = op === 'in' || op === 'not in' ? Array.isArray(value) && value.every(plain) : plain(value)
  if (!ok) throw new AppError('BadRequestError', op === 'in' || op === 'not in'
    ? `${field}'s filter value must be a list of text, numbers, true or false`
    : `${field}'s filter value must be text, a number, true or false, or null`)
}

/** Postgres's refusals of a value its column's type can't hold: not a number, not a date, too large, a null byte. */
const MISFIT_CODES = new Set(['22P02', '22007', '22008', '22003', '22021', '22P05'])

/** Runs a read a caller filtered. Where the database refuses one of their values as no value of its column ("abc" for a
 *  whole number), the refusal names the column; any other failure stays a failure. The database decides what suits a
 *  column, so nothing it takes is refused here. */
export async function readFiltered<T>(filters: Filter[] | undefined, read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    const { code, message = '' } = error as { code?: string; message?: string }
    if (!code || !MISFIT_CODES.has(code)) throw error
    const values = plainValues(filters)
    // Postgres quotes the value "abc", DuckDB 'abc'.
    const misfit = values.find(({ value }) => message.includes(`"${String(value)}"`) || message.includes(`'${String(value)}'`)) ?? values.find(({ value }) => String(value).includes('\u0000'))
    if (!misfit) throw error
    throw new AppError('BadRequestError', `${misfit.field}'s filter value ${JSON.stringify(misfit.value)} does not suit the column`)
  }
}

/** Every plain value the filters test a column against, those inside related filters included. */
function plainValues(filters: unknown): { field: string; value: unknown }[] {
  return (Array.isArray(filters) ? filters : []).flatMap((filter): { field: string; value: unknown }[] => {
    const [field, , value] = filter as [string, string, unknown]
    if (value && typeof value === 'object' && !Array.isArray(value)) return plainValues((value as { filters?: unknown }).filters)
    return (Array.isArray(value) ? value : [value]).filter((v) => v !== null).map((v) => ({ field, value: v }))
  })
}

// Builds the permission-scoped WHERE fragment shared by list, count,
// group-count, and search: read permission + created_by narrowing + user-permission
// narrowing + caller filters. Throws PermissionError (none) or
// ValidationError (single / bad filter). Returns the resolved meta, table
// name, and column set too.
export async function scopedWhere(
  table: string,
  user: string,
  callerFilters: Filter[],
  relatedDepth = 0,
  // Shared across the whole recursion of ONE request — counts every
  // compiled related spec so breadth is bounded, not just depth.
  hopBudget = { hops: 0 },
  // #2001: leave the Table's Lookup and Count columns out, as unknown columns. Set by the read that works one out, so
  // that a worked-out column never reads another (one hop), and two Tables that look each other up never loop.
  opts: { storedColumnsOnly?: boolean } = {},
) {
  if (!Array.isArray(callerFilters))
    throw new AppError('ValidationError', 'filters must be an array of [field, operator, value]')
  // #1021: a view reads as its base, and only as its base: every check
  // below names the base Table, and the view's filter is one more system
  // condition on top.
  const resolved = await resolveView(table)
  table = resolved.table
  const meta = await getMeta(table)
  // scopedWhere compiles SQL against the local physical table, which a
  // source-bound Table does not have. Public entry points dispatch bound
  // Tables before reaching here; this guard covers the rest — notably a
  // 'related' filter TARGETING a bound Table (its rows live on the source,
  // so a scoped subquery cannot be compiled) and any future direct caller.
  if (isBound(meta))
    throw new AppError(
      'ValidationError',
      `${table} is bound to data source ${meta.data_source} — this operation cannot compile against it${relatedDepth > 0 ? " (a 'related' filter cannot target a source-bound Table)" : ''}`,
    )
  const scope = await permissionScope(user, table, 'read')
  if (scope === 'none')
    throw await permissionRefusal(user, table, 'read')
  if (meta.kind === 'settings')
    throw new AppError(
      'ValidationError',
      `${table} is a Settings Table and has no list — open it directly by its name`,
    )
  const readable = await permittedColumns(user, table, 'read')
  const cols = columnSet(meta, readable)
  // #2001: a Lookup or a Count the caller may read on this Table is named like any of its columns. Added here, before
  // the own-rows columns are worked out below, so that one granted on a person's own rows is read on those alone.
  const workedOutColumns = opts.storedColumnsOnly ? [] : meta.columns.filter((column) => isWorkedOutColumn(column) && includesColumn(readable, column))
  for (const column of workedOutColumns) cols.add(column.column_name)
  const tbl = await tableRelation(table)
  // Callers always speak the logical row key (`row_id`); only the SQL we emit
  // uses the physical one, which differs for `Table` alone (see meta.ts).
  const phys = (field: string) => (field === ROW_KEY ? meta.row_key : field)
  // The Columns read only on the caller's own rows, each with the person
  // columns that make a row theirs in the grants reaching it.
  const unrestricted = await permittedColumns(user, table, 'read', NOBODYS_ROW)
  const grants = await permissionGrants(user, table, 'read')
  const ownRowColumns = new Map(meta.columns.filter((column) =>
    cols.has(column.column_name) && !includesColumn(unrestricted, column)).map((column) => [column.column_name,
    [...new Set(grants.filter((grant) => includesColumn(new Set(grant.columns), column)).flatMap((grant) => grant.people))]]))
  // Apply the Column's own scope before selecting, sorting or aggregating.
  // An unrelated unrestricted Row grant must never expose this value.
  // #2001: a Lookup or a Count has no column of its own: it is read as the subquery that works it out for this
  // caller, so it can be selected, filtered and sorted by like a stored column.
  const workedOut = new Map<string, ReturnType<typeof sql>>()
  const stored = (field: string): ReturnType<typeof sql> => workedOut.get(field) ?? sql`${sql(phys(field))}`
  const readExpression = (field: string): ReturnType<typeof sql> => ownRowColumns.has(field)
    ? sql`case when ${ownRowsCondition(tbl, user, ownRowColumns.get(field)!)} then ${stored(field)} else null end`
    : stored(field)
  for (const column of workedOutColumns)
    workedOut.set(column.column_name, (await workedOutExpression(meta, column, user, {
      reference: (reference) => (cols.has(reference.column_name) ? readExpression(reference.column_name) : null),
      rowId: sql`${sql(meta.row_key)}`,
    })).frag)

  const filters = [...callerFilters]
  // Extra WHERE fragments that can't be expressed as plain [field, op, value]
  // filters (they need OR with IS NULL).
  const extraConds: ReturnType<typeof sql>[] = [(await mandatoryWhere(meta, user)).frag]
  if (resolved.view) extraConds.push(viewCondition(tbl, resolved.filters))
  if (scope === 'own_rows') extraConds.push(ownRowsCondition(tbl, user, await ownRowPeople(user, table, 'read')))
  // PERM-005: user permissions narrow by the table itself and by any
  // Reference column pointing at a restricted table. An UNSET reference does
  // not disqualify a row — the restriction applies to values, so NULL passes
  // (matches the detail-read check in permissions.ts, which skips empty
  // values).
  const bypass = await isPrivileged(user)
  // PERM-007: child rows are only as visible as the rows they hang on. The
  // Table grant says "may read rows of this shape"; the PARENT decides which
  // ones. Metadata already names every Table that can hold these rows (the
  // ones carrying a Sub-table column pointing here), so each becomes a
  // branch scoped to what the caller may see of it — and a parent Table the
  // caller cannot read at all contributes no branch, hiding its children.
  if (meta.kind === 'sub_table')
    extraConds.push((await parentScopeCond(meta.name, user)).frag)
  // #342: likewise a comment or an edit is only as visible as its row.
  if (ROW_ATTACHED_TABLES.has(meta.name))
    extraConds.push((await attachedRowScopeCond(meta.name, user, callerFilters)).frag)
  if (!bypass) {
    // #1454: a Table about places reads only within the person's places (or their own rows)
    const places = await placeCondition(table, user, tbl)
    if (places) extraConds.push(places.frag)
    const scope = tableScope(meta, await getScopeMap(user))
    if (scope?.none) extraConds.push(sql`false`)
    else if (scope) {
      if (scope.own) filters.push([ROW_KEY, 'in', [...scope.own]])
      for (const ref of scope.refs)
        extraConds.push(ref.unsetPasses
          ? sql`(${sql(ref.column)} is null or ${sql(ref.column)} in ${sql([...ref.allowed])})`
          : sql`${sql(ref.column)} in ${sql([...ref.allowed])}`)
    }
  }
  // #432: history outlives its Table, but never attaches to a namesake
  // created later. On a system-written Table, a row naming a Table is listed
  // only if that name has not been re-created since the row was written.
  // (Both dates come from the database clock.)
  // NOT EXISTS, not a scalar subquery: the planner turns it into an anti-join
  // (a per-row subplan made an unfiltered count ~100x slower on 1M rows).
  // Columns are qualified with the relation because this predicate can nest
  // inside a 'related' filter's subquery.
  if (meta.system_written)
    for (const f of meta.columns)
      if (f.column_type === 'Reference' && f.reference_table === 'Table')
        extraConds.push(sql`not exists (
          select 1 from table_def td
          where td.name = ${sql(tbl)}.${sql(f.column_name)}
            and td.created_at > ${sql(tbl)}.created_at)`)
  // SQL fragments are thenables in the postgres client — awaiting one would
  // EXECUTE it. Async compilation therefore passes fragments boxed in
  // { frag } so `await` only ever resolves the box, never the fragment.
  const conds: ReturnType<typeof sql>[] = []
  for (const flt of filters) conds.push((await compileFilter(flt)).frag)

  async function compileFilter(flt: Filter): Promise<{ frag: ReturnType<typeof sql> }> {
    if (!Array.isArray(flt) || flt.length !== 3)
      throw new AppError('ValidationError', 'Each filter must be [field, operator, value]')
    const [field, op, value] = flt
    assertColumn(cols, field, 'filter')
    if (!OPS.includes(op as (typeof OPS)[number]))
      throw new AppError('ValidationError', `Unknown filter operator ${op}`)
    let condition: { frag: ReturnType<typeof sql> }
    if (op === 'related') condition = await relatedCond(field, value)
    // #835: rows holding NONE of a sub-table's matching rows ("people with no
    // role of their own"). Only the via shape: negating a Reference match
    // would also have to decide what an empty reference means.
    // #835, #1276: rows linked to NONE of the matching rows ("Not linked to…").
    // A row whose link is empty is not linked, so it is kept: an IN over an
    // empty link is null, which `coalesce` reads as "not linked".
    else if (op === 'not related') {
      const { frag } = await relatedCond(field, value)
      condition = { frag: sql`not coalesce(${frag}, false)` }
    } else if (op === TAGGED) {
      condition = await taggedCond(field, value)
    } else {
      assertPlainValue(field, op, value)
      condition = { frag: plainCond(field, op, value) }
    }
    return { frag: ownRowColumns.has(field)
      ? sql`(${ownRowsCondition(tbl, user, ownRowColumns.get(field)!)} and ${condition.frag})`
      : condition.frag }
  }

  // #1867: rows carrying any of these tags, each by the word it has or one it had, however it is spelled. It adds to the
  // conditions above, so it finds only rows the caller may read, and a tag only on others finds none, as one nobody uses
  // does. The tags are looked up first: joined in, Postgres could take seconds over a Table whose tags it has not counted yet.
  async function taggedCond(field: string, words: unknown): Promise<{ frag: ReturnType<typeof sql> }> {
    if (field !== ROW_KEY || !Array.isArray(words) || !words.length || !words.every((word) => typeof word === 'string' && word.trim()))
      throw new AppError('ValidationError', `A tag filter is ['${ROW_KEY}', '${TAGGED}', a list of tags]`)
    const any = (words as string[]).map(hasWord).reduce((all, one) => sql`${all} or ${one}`)
    const tags = await sql<{ row_id: string }[]>`select row_id from tag where ref_table = ${meta.name} and (${any})`
    return { frag: tags.length ? sql`${sql(tbl)}.${sql(meta.row_key)}::text in (select ref_name from tag_link
      where ref_table = ${meta.name} and tag_id in ${sql(tags.map((tag) => tag.row_id))})` : sql`false` }
  }

  function plainCond(logicalField: string, op: string, value: unknown): ReturnType<typeof sql> {
    const field = stored(logicalField)
    switch (op) {
      // Null-aware like '!=' below: `[col, '=', null]` means "is empty"
      // (person-resolution: the Person picker's `replaced_by` filter).
      case '=': return value === null ? sql`${field} is null` : sql`${field} = ${value as string}`
      case '!=': return sql`${field} is distinct from ${value as string}`
      case '>': return sql`${field} > ${value as string}`
      case '<': return sql`${field} < ${value as string}`
      case '>=': return sql`${field} >= ${value as string}`
      case '<=': return sql`${field} <= ${value as string}`
      // A person is found by either of their names (#1813); both have the same rights.
      case 'like': return meta.name === 'Person' && logicalField === 'full_name'
        ? sql`(${field}::text ilike ${value as string} or display_name ilike ${value as string})`
        : sql`${field}::text ilike ${value as string}`
      case 'not like': return sql`${field}::text not ilike ${value as string}`
      case 'is blank': return sql`(${field} is null or ${field}::text = '')`
      case 'is not blank': return sql`(${field} is not null and ${field}::text <> '')`
      // An empty list: in nothing matches nothing, not in nothing excludes
      // nothing (#1137), as on a connected Table's drivers.
      case 'in': return (value as string[]).length ? sql`${field} in ${sql(value as string[])}` : sql`false`
      default: return (value as string[]).length ? sql`${field} not in ${sql(value as string[])}` : sql`true`
    }
  }

  // See the NAV-002 note on OPS: relationship filters compile to
  // permission-scoped subqueries by recursing into the TARGET table's own
  // scopedWhere, so every hop applies that table's read scoping.
  async function relatedCond(
    field: string,
    raw: unknown,
  ): Promise<{ frag: ReturnType<typeof sql> }> {
    if (relatedDepth >= MAX_RELATED_DEPTH)
      throw new AppError(
        'ValidationError',
        `'related' filters nest at most ${MAX_RELATED_DEPTH} levels deep`,
      )
    if (++hopBudget.hops > MAX_RELATED_HOPS)
      throw new AppError(
        'ValidationError',
        `At most ${MAX_RELATED_HOPS} 'related' hops per request`,
      )
    const spec = parseRelatedSpec(raw)
    const target = await scopedWhere(spec.table, user, spec.filters ?? [], relatedDepth + 1, hopBudget)

    if (spec.via) {
      if (field !== ROW_KEY)
        throw new AppError('ValidationError', `A via-related filter applies to '${ROW_KEY}'`)
      const owns = meta.columns.some(
        (f) => f.column_type === 'Sub-table' && f.row_table === spec.via,
      )
      if (!owns)
        throw new AppError('ValidationError', `${meta.name} has no sub-table ${spec.via}`)
      const viaMeta = await getMeta(spec.via)
      // #881: or a link to a row of any Table that may name spec.table; its
      // Table column must then name it too.
      const viaCol = viaMeta.columns.find(
        (f) =>
          f.column_name === spec.column &&
          f.column_type === 'Reference' &&
          ((!!f.reference_table && linkBase(f) === target.meta.name) || (!!f.table_column && linksTo(f.choices, spec.table))),
      )
      if (!viaCol)
        throw new AppError(
          'ValidationError',
          `${spec.via}.${spec.column} is not a Reference to ${spec.table}`,
        )
      if (spec.parentfield !== undefined) {
        const owner = meta.columns.some(
          (f) =>
            f.column_type === 'Sub-table' &&
            f.row_table === spec.via &&
            f.column_name === spec.parentfield,
        )
        if (!owner)
          throw new AppError(
            'ValidationError',
            `${meta.name}.${spec.parentfield} is not a Sub-table column of ${spec.via} rows`,
          )
      }
      // #917: a line-item Reference filters only through grids and line-item
      // Columns this reader may read on every row; a hidden relationship must
      // not shape the answer.
      const grids: string[] = []
      const rows = await leastReachedRows(user, table, 'read')
      for (const link of meta.columns.filter((f) => f.column_type === 'Sub-table' && f.row_table === spec.via &&
        (spec.parentfield === undefined || f.column_name === spec.parentfield))) {
        let everywhere = true
        for (const row of rows)
          everywhere &&= includesColumn(await permittedColumns(user, table, 'read', row), link)
            && includesColumn(await childColumns(user, meta.name, spec.via, link.row_id, 'read', row), viaCol)
        if (everywhere) grids.push(link.column_name)
      }
      if (!grids.length)
        throw new AppError('PermissionError', `No read permission on ${spec.via}.${spec.column}`)
      // Depth-indexed alias: self-referential or repeated-table nesting
      // resolves by construction, not by lexical-scoping luck (#106 review).
      const v = sql(`v${relatedDepth}`)
      const inRows = sql`${v}.${sql(spec.column!)} in (select ${sql(target.meta.row_key)} from ${sql(target.table)} where ${target.where})`
      const inTarget = viaCol.table_column ? sql`${v}.${sql(viaCol.table_column)} = ${spec.table} and ${inRows}` : inRows
      // `parent` holds the OWNING row's id, so it joins against this table's
      // own row key.
      const owner = sql`${sql(tbl)}.${sql(meta.row_key)}`
      return {
        frag:
          spec.parentfield !== undefined
            ? sql`exists (
                select 1 from ${sql(await tableRelation(spec.via))} ${v}
                where ${v}.parent = ${owner} and ${v}.parenttype = ${meta.name}
                  and ${v}.parentfield = ${spec.parentfield} and ${inTarget})`
            : sql`exists (
                select 1 from ${sql(await tableRelation(spec.via))} ${v}
                where ${v}.parent = ${owner} and ${v}.parenttype = ${meta.name}
                  and ${v}.parentfield in ${sql(grids)} and ${inTarget})`,
      }
    }

    // #1276: a back-link, "Suppliers linked to these Orders": rows of this
    // Table the target's Reference column points at, or (`parent`) the rows
    // holding matching sub-table rows. The column must be one the reader may
    // read on the target, so a hidden relationship never shapes the answer.
    if (spec.column !== undefined) {
      if (field !== ROW_KEY)
        throw new AppError('ValidationError', `A back-link related filter applies to '${ROW_KEY}'`)
      const own = sql`${sql(tbl)}.${sql(meta.row_key)}`
      if (spec.column === 'parent') {
        if (target.meta.kind !== 'sub_table')
          throw new AppError('ValidationError', `${spec.table} rows are not held by ${meta.name}`)
        const holding = meta.columns.filter((f) => f.column_type === 'Sub-table' && f.row_table === target.meta.name)
        if (!holding.length)
          throw new AppError('ValidationError', `${spec.table} rows are not held by ${meta.name}`)
        const reaches = await Promise.all((await leastReachedRows(user, table, 'read')).map((row) => permittedColumns(user, table, 'read', row)))
        const grids = holding.filter((f) => reaches.every((reach) => includesColumn(reach, f))).map((f) => f.column_name)
        if (!grids.length)
          throw new AppError('PermissionError', `No read permission on ${meta.name}'s ${spec.table} rows`)
        return {
          frag: sql`${own} in (select parent from ${sql(target.table)}
            where parenttype = ${meta.name} and parentfield in ${sql(grids)} and ${target.where})`,
        }
      }
      assertColumn(target.cols, spec.column, 'filter')
      const backCol = target.meta.columns.find((f) => f.column_name === spec.column && f.column_type === 'Reference')
      if (!backCol || !((!!backCol.reference_table && linkBase(backCol) === meta.name) ||
        (!!backCol.table_column && linksTo(backCol.choices, meta.name))))
        throw new AppError('ValidationError', `${spec.table}.${spec.column} is not a Reference to ${meta.name}`)
      // An any-table link names its Table in a second column, read like the first.
      if (backCol.table_column) assertColumn(target.cols, backCol.table_column, 'filter')
      const pointed = target.readExpression(spec.column)
      const ofThisTable = backCol.table_column ? sql` and ${target.readExpression(backCol.table_column)} = ${meta.name}` : sql``
      return {
        frag: sql`${own} in (select ${pointed} from ${sql(target.table)}
          where ${target.where} and ${pointed} is not null${ofThisTable})`,
      }
    }

    // Only nested rows have a parent column: elsewhere assertColumn has refused it (#1310).
    if (field === 'parent') {
      const owns = target.meta.columns.some(
        (f) => f.column_type === 'Sub-table' && f.row_table === meta.name,
      )
      if (!owns)
        throw new AppError('ValidationError', `${spec.table} does not contain ${meta.name} rows`)
      return {
        frag: sql`(parenttype = ${spec.table} and parent in (select ${sql(target.meta.row_key)} from ${sql(target.table)} where ${target.where}))`,
      }
    }

    const refCol = meta.columns.find(
      (f) => f.column_name === field && f.column_type === 'Reference',
    )
    // #1021: a link to a view and one to its base hold the same rows.
    if (!refCol || !refCol.reference_table || linkBase(refCol) !== target.meta.name)
      throw new AppError(
        'ValidationError',
        `${meta.name}.${field} is not a Reference to ${spec.table}`,
      )
    return {
      frag: sql`${sql(phys(field))} in (select ${sql(target.meta.row_key)} from ${sql(target.table)} where ${target.where})`,
    }
  }

  const allConds = [...conds, ...extraConds]
  const where = allConds.length ? allConds.reduce((acc, c) => sql`${acc} and ${c}`) : sql`true`
  return { meta, table: tbl, cols, where, phys, readExpression, ownRowColumns }
}

// One OR-branch per Table that can own rows of this child Table: 'all' scope
// admits every row parented there, 'own_rows' admits only those hanging off
// the caller's own rows, 'none' admits nothing. No branch at all means no
// reachable parent, so the child list is empty rather than wide open.
// Boxed in { frag } for the same reason compileFilter is: a bare fragment is
// a thenable, and awaiting it would run the query instead of returning it.
async function parentScopeCond(
  childTable: string,
  user: string,
): Promise<{ frag: ReturnType<typeof sql> }> {
  const holders = await sql`
    select distinct parent as holder from column_def
    where column_type = 'Sub-table' and row_table = ${childTable}`
  const branches: ReturnType<typeof sql>[] = []
  // #1244: the parent's Data Scope too, exactly as a list of the parent applies it (scopedWhere below),
  // so a child row is never listed under a parent the caller may not read.
  const scopes = (await isPrivileged(user)) ? null : await getScopeMap(user)
  for (const h of holders) {
    const holder = h.holder as string
    // The holder is the Table whose column names this child, so it exists,
    // and the engine refuses sub-tables on a source-bound Table.
    // #1764: the rows of an app that is off or can't run here are nobody's to read, and stop no other app's.
    const holderMeta = await orWhenAppUnavailable(() => getMeta(holder), () => null)
    if (!holderMeta) continue
    const scope = await permissionScope(user, holder, 'read')
    if (scope === 'none') continue
    const dataScope = scopes ? tableScope(holderMeta, scopes) : null
    if (dataScope?.none) continue
    const narrowed: ReturnType<typeof sql>[] = []
    if (dataScope?.own) narrowed.push(sql`${sql(physicalRowKey(holder))} in ${sql([...dataScope.own])}`)
    for (const ref of dataScope?.refs ?? [])
      narrowed.push(ref.unsetPasses
        ? sql`(${sql(ref.column)} is null or ${sql(ref.column)} in ${sql([...ref.allowed])})`
        : sql`${sql(ref.column)} in ${sql([...ref.allowed])}`)
    // #1454: and the parent's places, as a list of the parent applies them
    if (scopes) {
      const places = await placeCondition(holder, user, await tableRelation(holder))
      if (places) narrowed.push(places.frag)
    }
    const relation = await tableRelation(holder)
    if (scope === 'own_rows') narrowed.push(ownRowsCondition(relation, user, await ownRowPeople(user, holder, 'read')))
    const scoped = narrowed.reduce((acc, c) => sql`${acc} and ${c}`, sql`true`)
    branches.push(
      !holderMeta.access_policy && !narrowed.length
        ? sql`parenttype = ${holder}`
        : sql`(parenttype = ${holder} and parent in (
             select ${sql(physicalRowKey(holder))} from ${sql(relation)}
             where ${(await mandatoryWhere(holderMeta, user)).frag} and ${scoped}))`,
    )
  }
  if (!branches.length) return { frag: sql`false` }
  // Parenthesized: this fragment is ANDed into the WHERE, and AND binds
  // tighter than the ORs inside it.
  const anyParent = branches.reduce((acc, b) => sql`${acc} or ${b}`)
  return { frag: sql`(${anyParent})` }
}

// #342: one OR-branch per Table that rows of this Comment/Version Table are
// attached to: the rows of it the caller may list (the same scoping a list
// of that Table applies, own-rows, Data Scopes and parents included) plus
// any row shared with them for reading. A Settings Table's single row goes
// with read on it. A Table the caller cannot read contributes only its
// shared rows; for Version, so does a Table with a column the caller's tiers
// do not reach (seesEveryColumn). A row on a Table that no longer exists,
// or one bound to an outside source, is left to the row's activity, which
// opens the row itself. Columns are qualified so the predicate also holds
// inside a 'related' subquery.
// A list that names its Table (the row's panels and apps all do) builds that
// one branch, without first reading which Tables the rows hang on. A row not
// attached to one row (#609: a File on a whole Table, or on nothing) has no
// row to defer to, so the grant on its own Table, already applied, governs.
// A row of a source-bound Table is opened through the bound read gate, so
// one passing that gate with no Data Scope narrowing it sees what hangs on
// every row of it; anyone else reaches those through the row itself.
export async function attachedRowScopeCond(
  table: string,
  user: string,
  callerFilters: Filter[],
): Promise<{ frag: ReturnType<typeof sql> }> {
  const rel = sql(await tableRelation(table))
  const pinned = callerFilters.find(
    (f) => Array.isArray(f) && f[0] === 'ref_table' && f[1] === '=' && typeof f[2] === 'string',
  )?.[2] as string | undefined
  const targets = pinned !== undefined
    ? [pinned]
    : (await sql`select distinct ref_table from ${rel} where ref_table is not null`).map((r) => String(r.ref_table))
  const scopes = await getScopeMap(user)
  const privileged = await isPrivileged(user)
  const branches: ReturnType<typeof sql>[] = []
  // #1751: a file put in a column the caller may not read is left out, wherever it is now.
  // A fragment is awaited as a query, so it is handed over inside an object, as `frag` is.
  const inOpenColumn = async (target: TableMeta, row: StoredRow) => {
    if (table !== 'File') return { open: 0, only: sql`` }
    const { open, every } = await openFilePaths(user, target, row)
    return { open: open.length, only: every ? sql`` : sql` and (${rel}.ref_column is null${open.length ? sql` or ${rel}.ref_column in ${sql(open)}` : sql``})` }
  }
  // One on no record: with the grant on File, but (#1751) one chosen for a column of a record not saved yet is its
  // uploader's, and theirs who may read that column.
  if (table === 'File') {
    const onNone: ReturnType<typeof sql> = sql`coalesce(${rel}.ref_name, '') = ''`
    branches.push(privileged ? onNone : sql`(${onNone} and (${rel}.ref_column is null or ${rel}.created_by = ${user}))`)
    const chosenFor = await sql`select distinct ref_table from ${rel} where ${onNone} and ref_column is not null and ref_table in ${sql(['', ...targets])} and ${!privileged}`
    for (const { ref_table } of chosenFor) {
      const target = await getMeta(String(ref_table)).catch(() => null)
      const { open } = target ? await openFilePaths(user, target) : { open: [] }
      if (open.length) branches.push(sql`(${onNone} and ${rel}.ref_table = ${ref_table} and ${rel}.ref_column in ${sql(open)})`)
    }
  }
  for (const target of targets) {
    if (privileged && !(await needsMandatoryRowRead(target))) {
      branches.push(sql`${rel}.ref_table = ${target}`)
      continue
    }
    const targetMeta = ROW_ATTACHED_TABLES.has(target) ? null : await getMeta(target).catch(() => null)
    if (!targetMeta) continue
    if (!targetMeta.access_policy) branches.push(sql`(${rel}.ref_table = ${target} and ${rel}.ref_name in (
      select share_name from share_in_force where share_table = ${target} and read = true
        and (person = ${user} or service_account = ${user}))${table === 'Version' ? sql`
      -- #1661: who else has the row is not told to someone a person shared it with, only to whom its app named.
      and (${rel}.data->'sharing' is null or ${rel}.ref_name in (
        select share_name from share_in_force where share_table = ${target} and read = true and set_by_app
          and (person = ${user} or service_account = ${user})))` : sql``})`)
    const scope = await permissionScope(user, target, 'read')
    if (scope === 'none') continue
    const ownHistoryOnly = SENSITIVE_HISTORY_TABLES.has(table) && !(await seesEveryColumn(user, targetMeta))
    if (ownHistoryOnly && !(await seesEveryColumn(user, targetMeta, { created_by: user }))) continue
    if (isBound(targetMeta)) {
      const narrowed = tableScope(targetMeta, scopes) !== null
      if (scope === 'all' && !narrowed && !ownHistoryOnly) branches.push(sql`(${rel}.ref_table = ${target}${(await inOpenColumn(targetMeta, NOBODYS_ROW)).only})`)
      continue
    }
    if (targetMeta.kind === 'settings') {
      if (!ownHistoryOnly) branches.push(sql`(${rel}.ref_table = ${target}${(await inOpenColumn(targetMeta, NOBODYS_ROW)).only})`)
      continue
    }
    const scoped = await scopedWhere(target, user, [])
    let visible = scoped.where
    if (ownHistoryOnly) {
      // Of the rows that only name them, those they read whole.
      const whole: string[] = []
      for (const column of await ownRowPeople(user, target, 'read'))
        if (await seesEveryColumn(user, targetMeta, { [column]: user })) whole.push(column)
      visible = sql`${scoped.where} and ${ownRowsCondition(scoped.table, user, whole)}`
    }
    const onRows = (where: typeof visible) => sql`${rel}.ref_table = ${target} and ${rel}.ref_name in (
      select ${sql(scoped.meta.row_key)} from ${sql(scoped.table)} where ${where})`
    const everyones = await inOpenColumn(targetMeta, NOBODYS_ROW)
    branches.push(sql`(${onRows(visible)}${everyones.only})`)
    // Someone may read a column on their own rows only: the rows they created, and each kind of row that names them.
    const kinds: [StoredRow, ReturnType<typeof sql>][] = [[{ created_by: user }, ownRowsCondition(scoped.table, user, [])]]
    for (const column of table === 'File' ? await ownRowPeople(user, target, 'read') : [])
      kinds.push([{ [column]: user }, sql`${sql(scoped.table)}.${sql(column)} = ${user}`])
    for (const [row, theirs] of kinds) {
      const own = await inOpenColumn(targetMeta, row)
      if (own.open > everyones.open) branches.push(sql`(${onRows(sql`${visible} and ${theirs}`)}${own.only})`)
    }
  }
  if (!branches.length) return { frag: sql`false` }
  const attached: ReturnType<typeof sql> = sql`(${branches.reduce((acc, b) => sql`${acc} or ${b}`)})`
  // It narrows every branch above, so it is asked of them all at once.
  return table === 'Version' && (pinned === undefined || pinned === 'Person')
    ? { frag: sql`${attached} and ${(await toldOfAccount(user, privileged)).frag}` } : { frag: attached }
}

/** #1942: a person's history names the MotherDuck accounts linked to them. Whoever may not open an account isn't told of
 *  it, though they may read the person: of these entries, only those about an account they may open, by their role and
 *  scopes or by a share. */
async function toldOfAccount(user: string, privileged: boolean): Promise<{ frag: ReturnType<typeof sql> }> {
  if (privileged && !(await needsMandatoryRowRead(MOTHERDUCK_ACCOUNT))) return { frag: sql`true` }
  const rel = sql(await tableRelation('Version'))
  const account = sql`${rel}.data->'motherduck_account'->>'account'`
  let told: ReturnType<typeof sql> = sql`${rel}.ref_table is distinct from 'Person' or ${rel}.data->'motherduck_account' is null`
  if (!(await getMeta(MOTHERDUCK_ACCOUNT)).access_policy) told = sql`${told} or ${account} in (
    select share_name from share_in_force where share_table = ${MOTHERDUCK_ACCOUNT} and read = true and (person = ${user} or service_account = ${user}))`
  if ((await permissionScope(user, MOTHERDUCK_ACCOUNT, 'read')) !== 'none') {
    const scoped = await scopedWhere(MOTHERDUCK_ACCOUNT, user, [])
    told = sql`${told} or ${account} in (select ${sql(scoped.meta.row_key)} from ${sql(scoped.table)} where ${scoped.where})`
  }
  return { frag: sql`(${told})` }
}

// DASH: count of matching rows (number card). Same permission scoping as
// getList; returns a single integer.
export function countDocs(...args: Parameters<typeof countDocsImpl>) {
  return appOperation(() => readFiltered(args[1], () => countDocsImpl(...args)))
}
async function countDocsImpl(
  table: string,
  filters: Filter[] = [],
  user = 'Administrator',
  opts: { withRetired?: boolean } = {},
): Promise<number> {
  // M3 seam: source-bound Tables count on the source (spec EDS-5).
  const meta = await getMeta(await storedTable(table))
  if (isBound(meta)) return boundCountDocs(meta, filters, user)
  const { table: tbl, where } = await scopedWhere(table, user, hideRetired(meta, filters, opts.withRetired))
  const [{ count }] = await sql`select count(*)::int as count from ${sql(tbl)} where ${where}`
  return count as number
}

// UI-026: grouped counts for a bar chart — one { label, value } per distinct
// value of `field`, honoring permissions and filters. Ordered by descending
// count then label for a stable chart.
export function groupCount(...args: Parameters<typeof groupCountImpl>) {
  return appOperation(() => readFiltered(args[2], () => groupCountImpl(...args)))
}
async function groupCountImpl(
  table: string,
  field: string,
  filters: Filter[] = [],
  user = 'Administrator',
): Promise<{ label: string; value: number }[]> {
  const boundMeta = await getMeta(await storedTable(table))
  if (isBound(boundMeta)) return boundGroupCount(boundMeta, field, filters, user)
  const { cols, table:tbl, where, phys, readExpression } = await scopedWhere(table, user, hideRetired(boundMeta, filters))
  assertColumn(cols, field, 'group_by')
  const rows = await sql`
    select permission_group.group_value::text as label, count(*)::int as value
    from ${sql(tbl)} cross join lateral (select ${readExpression(field)} as group_value) permission_group
    where ${where}
    group by permission_group.group_value
    order by value desc, label asc`
  return rows.map((r) => ({ label: (r.label as string) ?? '', value: r.value as number }))
}

// NAV-002: scoped aggregates over the same filter language the list
// accepts — the true count (and optionally a sum) so a pane footer never
// has to add up only the rows it happened to fetch. The sum comes back as
// a STRING: Currency is numeric(21,9) and a float64 cast would silently
// lose precision the list path preserves (#106 review) — the client
// decides how to format, the server never rounds.
// #2001: a Count is a whole number, summed like one.
const SUMMABLE_TYPES = new Set(['Int', 'Float', 'Currency', 'Count'])

export function aggregateDocs(...args: Parameters<typeof aggregateDocsImpl>) {
  return appOperation(() => readFiltered(args[1], () => aggregateDocsImpl(...args)))
}
async function aggregateDocsImpl(
  table: string,
  filters: Filter[] = [],
  sumField?: string,
  user = 'Administrator',
): Promise<{ count: number; sum: string | null }> {
  // Bound Tables: counts push down to the driver; sums are not implemented
  // on the source path yet — reject rather than 500 on a missing table.
  const boundMeta = await getMeta(await storedTable(table))
  if (isBound(boundMeta)) {
    if (sumField)
      throw new AppError(
        'ValidationError',
        `${table} is bound to data source ${boundMeta.data_source} — :aggregate sums are not supported on bound Tables yet`,
      )
    return { count: await boundCountDocs(boundMeta, filters, user), sum: null }
  }
  const { meta, cols, table:tbl, where, readExpression } = await scopedWhere(table, user, hideRetired(boundMeta, filters))
  if (!sumField) {
    const [row] = await sql`select count(*)::int as count from ${sql(tbl)} where ${where}`
    return { count: row.count as number, sum: null }
  }
  assertColumn(cols, sumField, 'sum')
  const sumCol = meta.columns.find((f) => f.column_name === sumField)
  if (!sumCol || !SUMMABLE_TYPES.has(sumCol.column_type))
    throw new AppError('ValidationError', `sum must name an Int, Float, or Currency column`, {
      sum: `${sumField} is not a summable column`,
    })
  const [row] = await sql`
    select count(*)::int as count, ${summed(sumCol, readExpression(sumField))}::text as sum
    from ${sql(tbl)} where ${where}`
  return { count: row.count as number, sum: row.sum as string | null }
}

/** A column's total over the rows. Nothing to add up is 0, but not for a Count (#2001): one the reader may not work
 *  out is empty on every row, and its total is empty too, never a 0 about rows they may not read. */
const summed = (column: { column_type: string }, value: ReturnType<typeof sql>): ReturnType<typeof sql> =>
  isWorkedOutColumn(column) ? sql`sum(${value})` : sql`coalesce(sum(${value}), 0)`

// #330: a summary view's totals — the count and the chosen sums overall and
// per value of one column, over EVERY matching row (same permission scope and
// filters as the list), so a report never adds up only the page it fetched.
// Groups come in the order the list sorts that column (empty last). Sums are
// strings for the same precision reason as aggregateDocs.
export interface Summary {
  count: number
  sums: Record<string, string | null>
  groups: { value: string | null; count: number; sums: Record<string, string | null> }[]
}
export function summarizeDocs(...args: Parameters<typeof summarizeDocsImpl>) {
  return appOperation(() => readFiltered(args[1], () => summarizeDocsImpl(...args)))
}
async function summarizeDocsImpl(
  table: string,
  filters: Filter[] = [],
  groupBy: string | undefined,
  sumFields: string[] = [],
  user = 'Administrator',
  opts: { withRetired?: boolean } = {},
): Promise<Summary> {
  // Bound Tables: counts push down to the driver; sums are not implemented
  // on the source path yet, as for :aggregate.
  const boundMeta = await getMeta(await storedTable(table))
  if (isBound(boundMeta)) {
    if (sumFields.length)
      throw new AppError(
        'ValidationError',
        `${table} is bound to data source ${boundMeta.data_source} — :summary sums are not supported on bound Tables yet`,
      )
    const count = await boundCountDocs(boundMeta, filters, user)
    // The driver orders by count and names an empty value ''; a summary lists
    // groups in the column's order, empty last, like every other Table.
    const groups = groupBy
      ? (await boundGroupCount(boundMeta, groupBy, filters, user))
          .map((g) => ({ value: g.label === '' ? null : g.label, count: g.value, sums: {} }))
          .sort((a, b) => (a.value === null ? 1 : b.value === null ? -1 : a.value < b.value ? -1 : a.value > b.value ? 1 : 0))
      : []
    return { count, sums: {}, groups }
  }
  const { meta, cols, table:tbl, where, phys, readExpression } = await scopedWhere(table, user, hideRetired(boundMeta, filters, opts.withRetired))
  for (const f of sumFields) {
    assertColumn(cols, f, 'sum')
    const col = meta.columns.find((c) => c.column_name === f)
    if (!col || !SUMMABLE_TYPES.has(col.column_type))
      throw new AppError('ValidationError', `sum must name an Int, Float, or Currency column`, {
        sum: `${f} is not a summable column`,
      })
  }
  if (groupBy) assertColumn(cols, groupBy, 'group_by')
  const sumSelect = sumFields.reduce(
    (acc, f, i) => sql`${acc}, ${summed(meta.columns.find((c) => c.column_name === f)!, readExpression(f))}::text as ${sql(`s${i}`)}`,
    sql``,
  )
  const sumsOf = (row: Record<string, unknown>) =>
    Object.fromEntries(sumFields.map((f, i) => [f, row[`s${i}`] as string | null]))
  const [total] = await sql`
    select count(*)::int as count ${sumSelect} from ${sql(tbl)} where ${where}`
  const groups = groupBy
    ? (
        await sql`
          select permission_group.group_value::text as value, count(*)::int as count ${sumSelect}
          from ${sql(tbl)} cross join lateral (select ${readExpression(groupBy)} as group_value) permission_group
          where ${where}
          group by permission_group.group_value
          order by permission_group.group_value asc`
      ).map((r) => ({ value: (r.value as string | null) ?? null, count: r.count as number, sums: sumsOf(r) }))
    : []
  return { count: total.count as number, sums: sumsOf(total), groups }
}

export function getList(table: string, args: ListArgs = {}, user = 'Administrator') {
  return appOperation(() => readFiltered(args.filters, () => getListImpl(table, args, user, true)))
}
/** #1970: a list's rows without its `total`, for a caller that wants only the rows: counting every matching row is a
 *  second pass over the Table. */
export function getRows(table: string, args: ListArgs = {}, user = 'Administrator') {
  return appOperation(() => readFiltered(args.filters, async () => (await getListImpl(table, args, user, false)).data))
}
async function getListImpl(table: string, args: ListArgs, user: string, counted: boolean) {
  // M3 seam: source-bound Tables list from the source — filters, sort and
  // paging pushed down to the driver (spec EDS-5).
  const boundMeta = await getMeta(await storedTable(table))
  if (isBound(boundMeta)) return boundGetList(boundMeta, args, user)
  const { meta, table:tbl, cols, where, phys, readExpression } = await scopedWhere(table, user, hideRetired(boundMeta, args.filters ?? [], args.with_retired === true))

  const fields = args.fields?.length ? args.fields : [ROW_KEY]
  for (const f of fields) assertColumn(cols, f, 'selected')
  // The wire format always names the key `row_id`; where the physical column
  // differs (`Table`), alias it back so callers see one shape.
  const selection = fields
    .map((f) => sql`${readExpression(f)} as ${sql(f)}`)
    .reduce((acc, frag) => sql`${acc}, ${frag}`)

  // The Table's own sort applies only if this reader may read that Column; an
  // order_by they ask for themselves is still refused below.
  const defaultSort = meta.sort_column && cols.has(meta.sort_column)
  let orderField = defaultSort ? meta.sort_column! : 'updated_at'
  let orderDir = (defaultSort && meta.sort_order || 'desc').toLowerCase()
  if (args.order_by) {
    const m = args.order_by.trim().match(/^([a-z][a-z0-9_]*)\s*(asc|desc)?$/i)
    if (!m) throw new AppError('ValidationError', `Invalid order_by ${args.order_by}`)
    orderField = m[1]
    orderDir = (m[2] ?? 'asc').toLowerCase()
  }
  assertColumn(cols, orderField, 'order_by')

  const limit = Math.min(Math.max(args.limit_page_length ?? 20, 1), 500)
  const offset = Math.max(args.limit_start ?? 0, 0)

  const rows = await sql`
    select ${selection} from ${sql(tbl)}
    where ${where}
    order by ${readExpression(orderField)} ${orderDir === 'desc' ? sql`desc` : sql`asc`}${orderField === ROW_KEY ? sql`` : sql`, ${sql(phys(ROW_KEY))} asc`}
    limit ${limit} offset ${offset}`
  const [{ count }] = counted ? await sql`
    select count(*)::int as count from ${sql(tbl)} where ${where}` : [{ count: 0 }]
  return { data: rows, total: count as number, limit_start: offset, limit_page_length: limit }
}
