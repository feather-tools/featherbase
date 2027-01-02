import { accessPolicySchema, type AccessPolicy } from './access-policy'
import { sql } from './db'
import { AppError } from './errors'
import { getMeta, type TableMeta } from './meta'
import { getRoles } from './permissions'
import { readOnce, remembering } from './permission-reads'
import { rightsOnce } from './rights-once'
import { tableRelation } from './table-engine'
import { ROW_ATTACHED_TABLES } from './row-readers'
import { linkBase, rememberStoredTables, storedTable } from './views'

const recordedReferences: Record<string, readonly [string, string]> = {
  Share: ['share_table', 'share_name'],
  'Access Log': ['ref_table', 'reference_name'],
}

/** #1863: an entry of it names every row its import wrote, in its column `touched`. */
const IMPORT_LOG = 'Import Log'

export async function needsMandatoryRowRead(table: string): Promise<boolean> {
  if (ROW_ATTACHED_TABLES.has(table) || Object.hasOwn(recordedReferences, table) || table === IMPORT_LOG) return true
  const [row] = await sql`select kind, to_jsonb(d)->'access_policy' as policy from table_def d where name = ${await policyHolder(table)}`
  return !!row?.policy || row?.kind === 'sub_table'
}

export async function tableAccessPolicy(table: string): Promise<AccessPolicy | undefined> {
  // Permission probes also name unavailable or absent Tables. Read only the
  // persisted ceiling here; metadata loading applies app availability later.
  // to_jsonb also works while older bootstrap migrations precede this column.
  const key = policyKey(table)
  const [row] = await readOnce(key, () => rightsOnce(key, async () => sql`select to_jsonb(d)->'access_policy' as policy from table_def d where name = ${await policyHolder(table)}`))
  return row?.policy == null ? undefined : accessPolicySchema.parse(row.policy)
}

const policyKey = (table: string) => JSON.stringify(['access policy', table])

/** #1975: the access policies of many Tables, read in one round trip and remembered for the pass in hand
 *  (permission-reads.ts), so that asking about each afterwards (tableAccessPolicy) sends nothing. Each is its policy
 *  holder's, as there. Outside such a pass it does nothing: each is asked when needed. */
export async function rememberAccessPolicies(tables: string[]): Promise<void> {
  const asked = [...new Set(tables)]
  if (!remembering() || !asked.length) return
  await rememberStoredTables(asked)
  const holders = new Map<string, string>()
  for (const table of asked) holders.set(table, await policyHolder(table))
  const rows = await sql`select name, to_jsonb(d)->'access_policy' as policy from table_def d where name in ${sql([...new Set(holders.values())])}`
  for (const table of asked)
    void readOnce(policyKey(table), async () => rows.filter((row) => row.name === holders.get(table)).map(({ policy }) => ({ policy })))
}

/** #1021: a view has no policy of its own; its base's governs it. Read from
 *  the persisted definition, like the policy itself. */
const policyHolder = storedTable

/** Signed or public storage URLs never override a protected row's access. */
export async function hasMandatoryRowAccess(table: string, rowId: string, depth = 0): Promise<boolean> {
  if (depth > 8) return true
  if (await tableAccessPolicy(table)) return true
  const meta = await getMeta(table).catch(() => null)
  if (meta?.kind === 'sub_table') {
    const [row] = await sql`select parenttype, parent from ${sql(await tableRelation(table))} where ${sql(meta.row_key)} = ${rowId}`
    return !!row?.parenttype && !!row?.parent && hasMandatoryRowAccess(String(row.parenttype), String(row.parent), depth + 1)
  }
  if (!ROW_ATTACHED_TABLES.has(table)) return false
  const [row] = await sql`select ref_table, ref_name from ${sql(await tableRelation(table))} where row_id = ${rowId}`
  return !!row?.ref_table && !!row?.ref_name && hasMandatoryRowAccess(String(row.ref_table), String(row.ref_name), depth + 1)
}

export async function admittedToTable(user: string, table: string): Promise<boolean> {
  const policy = await tableAccessPolicy(table)
  if (!policy) return true
  return admittedHolding(await getRoles(user), table)
}

/** admittedToTable for someone holding `roles` (#1254: roles read once for many people). */
export async function admittedHolding(roles: string[], table: string): Promise<boolean> {
  const policy = await tableAccessPolicy(table)
  return !policy || policy.roles.some(role => roles.includes(role))
}

export async function assertMandatoryAccess(user: string, meta: TableMeta, row: Record<string, unknown>, depth = 0): Promise<void> {
  if (depth > 8) throw new AppError('PermissionError', 'This work is not available to you')
  if (meta.kind === 'sub_table' && row.parenttype && row.parent) {
    const parent = await getMeta(String(row.parenttype))
    const [value] = await sql`select * from ${sql(await tableRelation(parent.name))} where ${sql(parent.row_key)} = ${String(row.parent)}`
    if (value) await assertMandatoryAccess(user, parent, value, depth + 1)
  }
  const reference = Object.hasOwn(recordedReferences, meta.name) ? recordedReferences[meta.name] : undefined
  if (reference && row[reference[0]] && row[reference[1]]) {
    const targetName = String(row[reference[0]])
    if (await tableAccessPolicy(targetName)) {
      const target = await getMeta(targetName)
      const [value] = await sql`select * from ${sql(await tableRelation(targetName))} where ${sql(target.row_key)} = ${String(row[reference[1]])}`
      if (!value) throw new AppError('PermissionError', 'This work is not available to you')
      await assertMandatoryAccess(user, target, value, depth + 1)
    }
  }
  if (meta.name === IMPORT_LOG && row.ref_table && row.created_by !== user && await tableAccessPolicy(String(row.ref_table))) {
    const [told] = await sql`select 1 from ${sql(await tableRelation(meta.name))} where ${sql(meta.row_key)} = ${String(row[meta.row_key])} and ${(await importLogWhere(user)).frag}`
    if (!told) throw new AppError('PermissionError', 'This work is not available to you')
  }
  const policy = meta.access_policy
  if (!policy) return
  if (depth > 8 || !(await admittedToTable(user, meta.name)))
    throw new AppError('PermissionError', 'This work is not available to you')
  const parentId = policy.inherit_column && row[policy.inherit_column]
  if (parentId) {
    const reference = meta.columns.find(c => c.column_name === policy.inherit_column)!
    const parent = await getMeta(linkBase(reference)!)
    const [value] = await sql`select * from ${sql(await tableRelation(parent.name))} where ${sql(parent.row_key)} = ${String(parentId)}`
    if (!value) throw new AppError('PermissionError', 'This work is not available to you')
    return assertMandatoryAccess(user, parent, value, depth + 1)
  }
  if ((policy.inherit_column && !policy.shared_column) || (policy.shared_column && !row[policy.shared_column] && row.created_by !== user))
    throw new AppError('PermissionError', 'This work is not available to you')
}

// Box the SQL fragment: returning a bare thenable would execute it.
export async function mandatoryWhere(meta: TableMeta, user: string, alias?: string, depth = 0): Promise<{ frag: ReturnType<typeof sql> }> {
  const policy = meta.access_policy
  if (!policy) {
    if (meta.name === IMPORT_LOG) return importLogWhere(user, alias)
    const reference = Object.hasOwn(recordedReferences, meta.name) ? recordedReferences[meta.name] : undefined
    return reference ? mandatoryReferencesWhere(user, ...reference) : { frag: sql`true` }
  }
  if (depth > 8 || !(await admittedToTable(user, meta.name))) return { frag: sql`false` }
  const relation = alias ?? await tableRelation(meta.name)
  const field = (name: string) => sql`${sql(relation)}.${sql(name)}`
  const base: ReturnType<typeof sql> = policy.shared_column
    ? sql`(${field(policy.shared_column)} is true or ${field('created_by')} = ${user})`
    : policy.inherit_column ? sql`false` : sql`true`
  if (!policy.inherit_column) return { frag: base }
  const reference = meta.columns.find(c => c.column_name === policy.inherit_column)!
  // #1021: inherited through a view, it is its base's rows that are judged.
  const parent = await getMeta(linkBase(reference)!)
  const parentAlias = `privacy_parent_${depth}`
  const inherited = await mandatoryWhere(parent, user, parentAlias, depth + 1)
  return { frag: sql`((${field(policy.inherit_column)} is null and ${base}) or ${field(policy.inherit_column)} in (
    select ${sql(parentAlias)}.${sql(parent.row_key)} from ${sql(await tableRelation(parent.name))} as ${sql(parentAlias)} where ${inherited.frag}))` }
}

/** The Tables with an access policy, each with its rows this person may see by it; none where the Table can't be read. */
async function protectedRows(user: string): Promise<{ table: string; rows: ReturnType<typeof sql> | null }[]> {
  const tables = await sql`select name from table_def d where to_jsonb(d)->'access_policy' is not null and to_jsonb(d)->'access_policy' <> 'null'::jsonb`
  const found: { table: string; rows: ReturnType<typeof sql> | null }[] = []
  for (const { name } of tables) {
    const meta = await getMeta(String(name)).catch(() => null)
    found.push({ table: String(name), rows: meta && sql`select ${sql(meta.row_key)} from ${sql(await tableRelation(meta.name))} where ${(await mandatoryWhere(meta, user)).frag}` })
  }
  return found
}

/** Audit streams also carry row references outside the document list path. */
export async function mandatoryReferencesWhere(user: string, tableColumn: string, rowColumn: string): Promise<{ frag: ReturnType<typeof sql> }> {
  let result: ReturnType<typeof sql> = sql`true`
  for (const { table, rows } of await protectedRows(user))
    result = sql`${result} and (${sql(tableColumn)} is distinct from ${table} or ${sql(rowColumn)} is null or ${rows ? sql`${sql(rowColumn)} in (${rows})` : sql`false`})`
  return { frag: result }
}

/** #1863: the same rule for the Import Log: an entry about a Table with an access policy is there for whoever did the
 *  import, and for someone who may see every row it wrote. One that recorded none says nothing of whose they are. */
export async function importLogWhere(user: string, alias?: string): Promise<{ frag: ReturnType<typeof sql> }> {
  const relation = alias ?? await tableRelation(IMPORT_LOG)
  const field = (name: string) => sql`${sql(relation)}.${sql(name)}`
  const touched = sql`jsonb_array_elements(case when jsonb_typeof(${field('touched')}) = 'array' then ${field('touched')} else '[]' end) wrote`
  let result: ReturnType<typeof sql> = sql`true`
  for (const { table, rows } of await protectedRows(user))
    result = sql`${result} and (${field('ref_table')} is distinct from ${table} or ${field('created_by')} = ${user}
      or ${rows ? sql`(exists (select 1 from ${touched}) and not exists (select 1 from ${touched} where (wrote->>'row_id' in (${rows})) is not true))` : sql`false`})`
  return { frag: result }
}
