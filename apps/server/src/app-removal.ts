// #1765: remove an app that is switched off, whether or not its code is still delivered. A System Manager previews
// it, then confirms that exact preview by typing the app's name. The preview IS the removal, run in one transaction
// and rolled back, so what it says and what happens can't differ.
//
// Only what the app created goes. A Table it took over (#1524) becomes an ordinary Table again; a role something else
// uses stays; another app's own records stay, and only their link to a removed Table is cleared.
import { createHash } from 'node:crypto'
import { withTransaction, sql } from './db'
import { AppError } from './errors'
import { leaveFileColumn } from './file-column-names'
import { afterCommitOf, afterDocumentCommit, discardingEffects } from './action-transaction'
import { allowedTables, anyTableLinkColumns } from './any-table-link'
import { ofAvailableApps, provisionApp } from './app-lifecycle'
import { suspendRuntimeApp } from './apps'
import { logAccess } from './audit'
import { TICKETS_APP } from './conversation'
import { ROW_ID_HOLDERS } from './document-activity'
import { saveDoc } from './document'
import { asNameList } from './installed-app-ledger'
import { invalidateMeta, physicalRowKey, ROW_KEY } from './meta'
import { PLATFORM_ROLES, permissionScope } from './permissions'
import { appCopies, removeCopy } from './read-only-copy'
import { canonical } from './runtime-migrations'
import { deleteStored } from './storage'
import { PLATFORM_SCHEMA } from './platform-schema'
import { quoteRelation, seriesKey, storedRelation, tableName } from './table-engine'
import { viewsOf } from './views'

type Row = Record<string, unknown>
type Where = ReturnType<typeof sql>

/** A line of words, with each record it names that stays as that record, and whether the viewer may open it. */
export type Words = (string | { record: { table: string; row: string; name: string; canOpen?: boolean } })[]
const theTable = (name: unknown) => ({ record: { table: 'Table', row: String(name), name: String(name) } })
const inOneLine = (words: Words) => words.map((part) => typeof part === 'string' ? part : part.record.name).join('')

export interface RemovalPreview {
  name: string
  title: string
  version: string | null
  /** Names this exact preview: the removal is refused once anything it covers has changed. */
  planId: string
  /** What stands in the way, each in words. Empty when the app can be removed. */
  blockers: Words[]
  /** The Tables that go, with the rows each holds. */
  tables: { table: string; label: string; rows: number }[]
  /** Everything else that goes, by kind. */
  goes: { what: string; count: number }[]
  /** The roles that go, with how many people and service accounts hold each. */
  roles: { role: string; people: number }[]
  jobs: string[]
  /** What changes in the Tables that stay. */
  changes: { table: string; column: string; rows: number; becomes: 'empty' | 'text' | 'gone' }[]
  stays: { what: string; why: string }[]
}

/** The record of what was done outlives the row it was done to, as in a permanent delete (purge.ts). */
const TESTIMONY: readonly string[] = ['access_log', 'act_as_change', 'request_log']
const HUNG = ROW_ID_HOLDERS.filter((h) => !TESTIMONY.includes(h.relation))
/** What names an app, by the column that does. Who was given access and when (Access Approval) is kept. */
const NAMING_APP = [
  ['app_role_binding', 'app'], ['org_chart_role_rule', 'app'], ['app_role_from_org_chart', 'app'], ['app_setting', 'app'],
  ['approval_type', 'app'], ['change_proposal', 'app'], ['glossary_term', 'app'], ['access_request', 'app_name'],
  ['runtime_action_result', 'app'], ['app_view', 'app'], ['dataset_place_drop', 'app'], ['dataset_place_drop', 'provider'],
] as const

const inWords = (relation: string) => relation.charAt(0).toUpperCase() + relation.slice(1).replaceAll('_', ' ')

/** Runs the whole removal inside the caller's transaction, and says what it did. The caller commits or rolls back. */
async function carryOut(name: string, user: string): Promise<{ preview: RemovalPreview; files: string[] }> {
  const [app] = await sql`select * from installed_app where name = ${name} for update`
  if (!app) throw new AppError('NotFoundError', `App ${name} is not installed`)
  if (!app.runtime_package) throw new AppError('ValidationError', `App ${name} has no code of its own, so it is uninstalled, not removed`)
  if (app.enabled) throw new AppError('ConflictError', `App ${name} is switched on. Switch it off first, then remove it`)

  const ledger = asNameList(app.tables)
  const tookOver = asNameList(app.adopted_tables)
  const owned = await sql<{ name: string; label: string | null; kind: string; module: string }[]>`
    select name, label, kind, module from table_def where owner_app = ${name} order by name`
  // A prefixed Table can only be the app's. A plain name may have been here first: it goes only when it is known not to have been.
  const madeByApp = (t: string) => t.includes('.') || (ledger.includes(t) && !tookOver.includes(t))
  const defs = owned.filter((t) => madeByApp(t.name))
  const going = defs.map((t) => t.name)
  const staying = owned.filter((t) => !madeByApp(t.name)).map((t) => t.name)

  const blockers: Words[] = []
  const changes: RemovalPreview['changes'] = []
  const stays: RemovalPreview['stays'] = []
  const tally = new Map<string, number>()
  const prints: unknown[] = []
  const files = new Set<string>()
  const platformTables = new Map((await sql<{ name: string }[]>`select name from table_def where system`).map((t) => [tableName(t.name), t.name]))
  const withId = new Set((await sql`select table_name from information_schema.columns
    where table_schema = ${PLATFORM_SCHEMA} and column_name = ${ROW_KEY}`).map((r) => String(r.table_name)))

  /** Deletes rows of a platform relation, counts them under `what`, and answers their ids. */
  const take = async (relation: string, where: Where, what = platformTables.get(relation) ?? inWords(relation)): Promise<string[]> => {
    const at = sql(`${PLATFORM_SCHEMA}.${relation}`)
    if (relation === 'file')
      for (const f of await sql`select file_url, thumbnail_url from ${at} where ${where}`)
        for (const url of [f.file_url, f.thumbnail_url]) if (url) files.add(String(url))
    const [gone] = await sql`with gone as (delete from ${at} where ${where} returning *)
      select count(*)::int as n, coalesce(sum(hashtextextended(gone::text, 0)), 0)::text as print
        ${withId.has(relation) ? sql`, coalesce(array_agg(row_id::text), '{}') as ids` : sql``} from gone`
    if (gone.n) {
      tally.set(what, (tally.get(what) ?? 0) + Number(gone.n))
      prints.push([relation, Number(gone.n), gone.print])
    }
    return (gone.ids as string[] | undefined) ?? []
  }

  /** What hangs on rows of `table` (all of them, or `ids`), and on that in turn: a file on a comment, a reply's tag. */
  const takeHung = async (table: string, ids: string[] | null, history = true): Promise<void> => {
    if (ids && !ids.length) return
    for (const h of HUNG) {
      if (!history && h.relation === 'version') continue
      const held = await take(h.relation, sql`${sql(h.tableColumn)} = ${table} ${ids ? sql`and ${sql(h.nameColumn)} = any(${ids})` : sql``}`)
      const holder = platformTables.get(h.relation)
      if (holder) await takeBelow(holder, held, history)
    }
  }
  /** The lines of platform records that went, and what hung on them. */
  const takeBelow = async (table: string, ids: string[], history: boolean) => {
    if (!ids.length) return
    for (const c of await sql`select row_table from column_def where parent = ${table} and column_type = 'Sub-table' order by 1`)
      await take(tableName(String(c.row_table)), sql`parenttype = ${table} and parent = any(${ids})`)
    await takeHung(table, ids, history)
  }
  /** Platform records that are about the app or its Tables (a grant, a workflow, a saved view). What was
   *  changed on one stays readable in its history, as when it is deleted by hand. */
  const takeRecords = async (relation: string, where: Where): Promise<string[]> => {
    const ids = await take(relation, where)
    const table = platformTables.get(relation)
    if (table) await takeBelow(table, ids, false)
    return ids
  }

  await findBlockers(name, going, staying, blockers)
  await loosenLinks(going, staying, user, blockers, changes, prints)

  // Grants the app made on Tables that stay. Another's deeper grant on one of those would end with it.
  const deeper = await sql`
    with recursive ours as (select row_id from permission where owner_app = ${name} or ref_table = any(${going})),
    below as (
      select p.row_id, p.ref_table, p.role from permission p join ours o on o.row_id in (p.parent_permission, p.requires_permission)
          or p.parent_column in (select row_id from column_def where parent = any(${going}))
        where p.row_id not in (select row_id from ours)
      union select p.row_id, p.ref_table, p.role from permission p join below b on b.row_id in (p.parent_permission, p.requires_permission))
    select distinct role, ref_table from below order by 1, 2`
  for (const { role, ref_table } of deeper)
    blockers.push(['The access of ', { record: { table: 'Role', row: String(role), name: String(role) } }, ' on ', theTable(ref_table), ' depends on a grant this app made. Remove that access first'])
  await sayWhichOpen(name, user, blockers)
  const ended = await takeRecords('permission', sql`owner_app = ${name} or ref_table = any(${going})`)

  const tables: RemovalPreview['tables'] = []
  for (const def of defs) {
    const relation = await storedRelation(def.name)
    const [{ here }] = await sql`select to_regclass(${quoteRelation(relation)}) is not null as here`
    let rows = 0
    if (here) {
      const [held] = await sql`select count(*)::int as n, coalesce(sum(hashtextextended(t::text, 0)), 0)::text as print from ${sql(relation)} t`
      rows = Number(held.n)
      prints.push([def.name, rows, held.print])
    }
    tables.push({ table: def.name, label: def.label ?? def.name, rows })
    // Its lines kept in a line-item Table that stays, with what hangs on each.
    for (const c of await sql`select distinct row_table from column_def where parent = ${def.name} and column_type = 'Sub-table' and row_table <> all(${going}) order by 1`) {
      const lines = String(c.row_table)
      const gone = await sql`delete from ${sql(await storedRelation(lines))} where parenttype = ${def.name} returning row_id`
      if (gone.length) tally.set(lines, (tally.get(lines) ?? 0) + gone.length)
      prints.push([lines, gone.map((g) => String(g.row_id)).sort()])
      await takeHung(lines, gone.map((g) => String(g.row_id)))
    }
    if (name === TICKETS_APP && here && def.name === 'tickets.ticket') {
      await take('comment_ticket', sql`true`, 'Comment\'s link to a ticket')
      await sql`update motherduck_account set review_ticket = null where review_ticket is not null`
    }
    await takeHung(def.name, null)
    if (def.kind === 'settings') await take('single_value', sql`table_name = ${def.name}`, 'Setting')
    await take('series', sql`starts_with(name, ${seriesKey(def.name, '')})`, 'Number series')
  }

  // Everything set up for those Tables: each platform record that links to one.
  const webhooks: string[] = []
  for (const p of await sql`select cd.parent, cd.column_name from column_def cd join table_def td on td.name = cd.parent
      where cd.column_type = 'Reference' and cd.reference_table = 'Table' and td.system and td.kind <> 'settings' order by 1, 2`) {
    const ids = await takeRecords(tableName(String(p.parent)), sql`${sql(String(p.column_name))} = any(${going})`)
    if (p.parent === 'Report') await takeRecords('auto_email_report', sql`report = any(${ids})`)
    if (p.parent === 'Webhook') webhooks.push(...ids)
  }
  await take('saved_view', sql`ref_table = any(${going})`)
  await take('table_view_default', sql`ref_table = any(${going})`)
  await take('glossary_link', sql`link_table = any(${going})`)
  await take('user_settings', sql`table_name = any(${going}) or table_name = ${`__app:${name}`}`, 'Personal choice')

  // Its jobs, their queue and their runs. The Request Log keeps that they ran.
  const jobs = (await sql`select method, title from scheduled_job where owner_app = ${name} order by method`).map((j) => ({ method: String(j.method), title: String(j.title ?? j.method) }))
  const methods = jobs.map((j) => j.method)
  await takeRecords('scheduled_job', sql`owner_app = ${name}
    or row_id in (select scheduled_job from featherbase.copy_refresh_schedule where target_table = any(${going}))`)
  await takeRecords('background_job', sql`method = any(${methods}) or starts_with(method, ${`${name}.`})
    or (job_status = 'queued' and (payload->>'table' = any(${going}) or payload->>'webhook' = any(${webhooks})))`)
  await take('job_execution', sql`method = any(${methods}) or starts_with(method, ${`${name}.`})`)

  for (const [relation, column] of NAMING_APP) await takeRecords(relation, sql`${sql(column)} = ${name}`)

  // Rights inside the app (#1772): who was given it, and the roles its jobs were compiled into, whose grants went above.
  const given = (await sql`select holder_kind, holder, thing from ${sql(`${PLATFORM_SCHEMA}.app_grant`)} where app = ${name} and kind = 'level' order by holder`)
    .map((r) => ({ holder_kind: String(r.holder_kind), holder: String(r.holder), level: String(r.thing) }))
  await take('app_grant', sql`app = ${name} and kind = 'level'`, 'Given the app')
  await take('app_grant', sql`app = ${name} and kind = 'duty'`, 'One more job')
  await take('app_level_change', sql`app = ${name}`, 'Changes to a level')
  await sql`delete from ${sql(`${PLATFORM_SCHEMA}.app_level_duty`)} where app = ${name}`
  await sql`delete from role where starts_with(row_id, ${`${name}:`}) and not exists (select 1 from permission where permission.role = role.row_id)`

  // Its cached reads. The loads of a read-only copy go with the copy, which finds their storage by these records.
  await take('dataset_snapshot', sql`starts_with(dataset, ${`${name}.`}) and dataset <> all(${await appCopies(name)})`)
  await take('dataset_miss', sql`starts_with(dataset, ${`${name}.`})`)

  // What people opened lately: not counted, since it moves whenever someone looks at a page.
  for (const table of going)
    await sql`delete from user_event where ref_key in (${`list:${table}`}, ${`row:${table}`})
      or starts_with(ref_key, ${`row:${table}/`}) or starts_with(ref_key, ${`list:${table}?`}) or starts_with(ref_key, ${`list:${table}/`})`
  await sql`delete from user_event where path = ${`/${name}`} or starts_with(path, ${`/${name}/`}) or starts_with(path, ${`/${name}?`})`

  // The Tables themselves, once nothing stands in the way: a view or a link on one would refuse it here.
  if (!blockers.length && await dropTables(name, going)) stays.push({ what: `The database schema ${name}`, why: 'It holds something that is none of the app\'s Tables' })

  await sweepHomePages(name, defs, tally)

  // The app moved such a Table into its own section of the sidebar (#1589), and nothing says where it was before.
  for (const table of staying) {
    const [section] = await sql`select h.label from home_page h join home_page_link l on l.parent = h.row_id and l.parenttype = 'Home Page'
      where l.link_to = ${table} and h.module = (select module from table_def where name = ${table}) order by h.row_id limit 1`
    stays.push({ what: table, why: section
      ? `The app took it over. It keeps its rows, is an ordinary Table again, and stays under ${section.label} in the sidebar`
      : 'The app took it over. It keeps its rows and is an ordinary Table again' })
  }
  await sql`update table_def set owner_app = null, physical_schema = null, physical_relation = null where name = any(${staying})`

  await sql`delete from installed_app where name = ${name}`
  // Another app's record of its own grants forgets the ones that went with these Tables, as when a Table is deleted.
  await sql`update installed_app set perms = perms - ${ended}::text[] where jsonb_typeof(perms) = 'array' and perms ?| ${ended}::text[]`

  // Last, so that only what still stands can hold a role.
  const roles: RemovalPreview['roles'] = []
  const holders: Record<string, string[]> = {}
  for (const role of asNameList(app.roles)) {
    const [here] = await sql`select 1 from role where row_id = ${role}`
    if (!here) continue
    const why = await roleUse(role)
    if (why) { stays.push({ what: `The role ${role}`, why }); continue }
    holders[role] = (await sql`select parent from has_role where role = ${role} order by parent`).map((r) => String(r.parent))
    await take('has_role', sql`role = ${role}`)
    await takeRecords('role', sql`row_id = ${role}`)
    roles.push({ role, people: holders[role].length })
  }

  const goes = [...tally].map(([what, count]) => ({ what, count })).sort((a, b) => a.what.localeCompare(b.what))
  const about = { name, title: String((app.manifest as { title?: unknown } | null)?.title ?? name), version: app.package_version as string | null }
  const said = { ...about, tables, goes, roles, jobs: jobs.map((j) => j.title), changes, stays }
  const planId = createHash('sha256').update(canonical(JSON.parse(JSON.stringify({ app, said, prints })))).digest('hex')

  // DEL-R8, DEL-R9: a removed Table's name answers with who removed it, and when.
  for (const { table, rows } of tables)
    await logAccess(user, 'delete_table', { table, scope: `removed with the app ${name}: ${rows} ${rows === 1 ? 'row' : 'rows'}`, required: true })
  await logAccess(user, 'remove_app', { row_id: name, method: 'remove app', scope: `${name}@${about.version}`, required: true,
    snapshot: { ...said, planId, role_holders: holders, given } })
  return { preview: { ...said, planId, blockers }, files: [...files] }
}

/** Drops the Tables with their columns, the read-only copies with their loads, and the app's own schema. True when that schema holds something else, and stays.
 *  No cascade: something `findBlockers` missed fails the whole removal. */
async function dropTables(name: string, going: string[]): Promise<boolean> {
  for (const copy of await appCopies(name)) await removeCopy(copy)
  const relations = await sql`select t.table_schema, t.table_name from information_schema.tables t
    join table_def d on d.physical_schema = t.table_schema and d.physical_relation = t.table_name
    where d.name = any(${going}) and d.data_source is null and t.table_type = 'BASE TABLE'`
  await sql`delete from column_def where parent = any(${going})`
  await sql`delete from table_def where name = any(${going})`
  if (relations.length) await sql.unsafe(`drop table ${relations.map((r) => quoteRelation(`${r.table_schema}.${r.table_name}`)).join(', ')}`)
  const [{ left }] = await sql`select (select count(*) from pg_class where relnamespace = to_regnamespace(${name}))::int
    + (select count(*) from pg_proc where pronamespace = to_regnamespace(${name}))::int
    + (select count(*) from pg_type where typnamespace = to_regnamespace(${name}))::int as left`
  if (!left) await sql.unsafe(`drop schema if exists ${quoteRelation(name)}`)
  return left > 0
}

/** Why the app can't be removed: each thing that stands on one of its Tables, or is at work on one. */
async function findBlockers(name: string, going: string[], staying: string[], blockers: Words[]): Promise<void> {
  const ownerOf = (owner: unknown) => owner ? ` (the app ${String(owner)})` : ''
  for (const table of going)
    for (const view of (await viewsOf(table)).filter((v) => !going.includes(v.name))) blockers.push(['The view ', theTable(view.name), ` is based on ${table}. Delete that view first`])
  for (const l of await sql`select c.parent, c.column_name, coalesce(c.reference_table, c.row_table) as target, t.owner_app from column_def c
      join table_def t on t.name = c.parent
      where (c.reference_table = any(${going}) or c.row_table = any(${going})) and c.parent <> all(${[...going, ...staying]}) order by 1, 2`)
    blockers.push([theTable(l.parent), `.${l.column_name}${ownerOf(l.owner_app)} links to ${l.target}. Remove that link first`])
  for (const link of (await anyTableLinkColumns(sql)).filter((l) => !going.includes(l.parent))) {
    const [c] = await sql`select c.choices, t.owner_app from column_def c join table_def t on t.name = c.parent
      where c.parent = ${link.parent} and c.column_name = ${link.column_name}`
    for (const target of allowedTables(c.choices as string | null).filter((t) => going.includes(t)))
      blockers.push([theTable(link.parent), `.${link.column_name}${ownerOf(c.owner_app)} may link to ${target}. Take ${target} off its list first`])
  }
  for (const s of await sql`select distinct v.table_name, v.field, v.value from single_value v
      join column_def c on c.parent = v.table_name and c.column_name = v.field
      where c.reference_table = 'Table' and v.value = any(${going}) and v.table_name <> all(${going}) order by 1, 2`)
    blockers.push([`The setting ${s.field} of `, theTable(s.table_name), ` names ${s.value}. Change that setting first`])
  for (const m of await sql`select copied_table from featherbase.master_sync
      where copied_table <> all(${going}) and (rule->>'master_table' = any(${going}) or rule->'link'->>'table' = any(${going})) order by 1`)
    blockers.push([theTable(m.copied_table), ' is kept in step with one of its Tables. End that sync first'])
  // Without the link that a Data Scope narrows by, the people it limits would see every row of the Table that stays.
  for (const s of await sql`select distinct c.parent, c.reference_table from column_def c
      join data_scope d on d.allow_table = c.reference_table
      where c.parent = any(${staying}) and c.reference_table = any(${going}) order by 1, 2`)
    blockers.push([`A Data Scope on ${s.reference_table} limits what someone sees of ${s.parent}. Change that Data Scope first`])
  for (const d of await sql`
      with ours as (select to_regclass(quote_ident(physical_schema) || '.' || quote_ident(physical_relation))::oid as oid
        from table_def where name = any(${going}) and data_source is null and kind <> 'settings'
          and name not in (select target_table from featherbase.table_copy where mode = 'read_only'))
      select distinct c.oid::regclass::text as what from pg_depend p join pg_rewrite r on r.oid = p.objid join pg_class c on c.oid = r.ev_class
        where p.classid = 'pg_rewrite'::regclass and p.refobjid in (select oid from ours)
      union select distinct k.conrelid::regclass::text from pg_constraint k
        where k.contype = 'f' and k.confrelid in (select oid from ours) and k.conrelid not in (select oid from ours where oid is not null) order by 1`)
    blockers.push([`${d.what}, made in the database itself, stands on one of its Tables. Remove it first`])
  // A load or a build holds its lock for as long as it runs, outside the lifecycle lock; an ordinary job can't be running now.
  const atWork = [...(await appCopies(name)).map((copy) => [`read-only-copy:${copy}`, copy]),
    ...(await sql`select distinct dataset from dataset_snapshot where starts_with(dataset, ${`${name}.`}) order by 1`).map((d) => [`dataset-snapshot:${d.dataset}`, String(d.dataset)])]
  for (const [lock, what] of atWork) {
    const [{ free }] = await sql`select pg_try_advisory_xact_lock(hashtext(${lock})) as free`
    if (!free) blockers.push([`${what} is being loaded now. Try again when that has finished`])
  }
}

/** Marks each record named in what stands in the way with whether this person may open it. A line-item Table has no
 *  page of its own; a Table of an app that is off, as this one is, opens for nobody. */
async function sayWhichOpen(app: string, user: string, blockers: Words[]): Promise<void> {
  const records = blockers.flat().flatMap((part) => typeof part === 'string' ? [] : [part.record])
  const opened = (r: (typeof records)[number]) => r.table === 'Table' ? r.row : r.table
  const defs = await sql<{ name: string; owner_app: string | null }[]>`select name, owner_app from table_def
    where name = any(${records.map(opened)}) and kind <> 'sub_table' and owner_app is distinct from ${app}`
  const open = new Set<string>()
  for (const { name } of await ofAvailableApps(defs)) if (await permissionScope(user, name, 'read') !== 'none') open.add(name)
  for (const record of records) record.canOpen = open.has(opened(record))
}

/** Another record keeps its place and loses only what pointed at a removed Table or row. Links from a Table the app
 *  took over become plain text, as an optional link is without its Table (#1587): the values stay. */
async function loosenLinks(going: string[], staying: string[], user: string, blockers: Words[], changes: RemovalPreview['changes'], prints: unknown[]): Promise<void> {
  for (const c of await sql`select parent, column_name, column_type from column_def
      where parent = any(${staying}) and (reference_table = any(${going}) or row_table = any(${going})) order by 1, 2`) {
    const table = String(c.parent), column = String(c.column_name)
    if (c.column_type === 'Sub-table') {
      await leaveFileColumn(sql, table, column)
      await sql`delete from column_def where parent = ${table} and column_name = ${column}`
      await sql`delete from custom_field where dt = ${table} and column_name = ${column}`
      changes.push({ table, column, rows: 0, becomes: 'gone' })
      continue
    }
    const [{ n }] = await sql`select count(${sql(column)})::int as n from ${sql(await storedRelation(table))}`
    await sql`update column_def set column_type = 'Data', reference_table = null where parent = ${table} and column_name = ${column}`
    // A custom column is made again from its own record at every start.
    await sql`update custom_field set column_type = 'Data', reference_table = null where dt = ${table} and column_name = ${column}`
    changes.push({ table, column, rows: Number(n), becomes: 'text' })
  }
  invalidateMeta()

  const pairs = await anyTableLinkColumns(sql)
  const naming = await sql<{ parent: string; column_name: string }[]>`select c.parent, c.column_name from column_def c join table_def t on t.name = c.parent
    where c.column_type = 'Reference' and c.reference_table = 'Table' and not t.system and t.kind <> 'settings' and t.data_source is null
      and c.parent <> all(${going}) order by 1, 2`
  for (const { parent, column_name } of naming) {
    const columns = [column_name, ...pairs.filter((p) => p.parent === parent && p.table_column === column_name).map((p) => p.column_name)]
    const key = physicalRowKey(parent)
    const rows = await sql`select * from ${sql(await storedRelation(parent))} where ${sql(column_name)} = any(${going}) order by ${sql(key)}`
    if (!rows.length) continue
    changes.push({ table: parent, column: columns.at(-1)!, rows: rows.length, becomes: 'empty' })
    prints.push([parent, column_name, rows.map((row) => String(row[key]))])
    const [def] = await sql`select kind, access_policy from table_def where name = ${parent}`
    if (def.kind === 'sub_table' || def.access_policy) {
      blockers.push([`${rows.length} ${rows.length === 1 ? 'row' : 'rows'} of `, theTable(parent), ` name one of its Tables in ${column_name} and can't be cleared from here. Clear them first`])
      continue
    }
    for (const row of rows) {
      try {
        // Through the engine, as any change to a record: its own app's rules run, and its history keeps what it pointed at.
        await saveDoc(parent, { [ROW_KEY]: row[key], updated_at: row.updated_at, ...Object.fromEntries(columns.map((c) => [c, null])) }, user)
      } catch (error) {
        if (!(error instanceof AppError)) throw error
        blockers.push([{ record: { table: parent, row: String(row[key]), name: `${parent} ${String(row[key])}` } }, ` points at one of its Tables and can't be cleared: ${error.message}`])
      }
    }
  }
}

/** The sidebar: shortcuts to the app and its Tables, and a module's page nobody changed that has nothing left on it. */
async function sweepHomePages(name: string, defs: readonly { name: string; module: string }[], tally: Map<string, number>): Promise<void> {
  const going = new Set(defs.map((d) => d.name))
  const toApp = (link: string) => link === `/${name}` || link.startsWith(`/${name}/`) || link.startsWith(`/${name}?`)
  let gone = 0
  for (const page of await sql`select row_id, shortcuts from home_page where shortcuts is not null`) {
    const stored = typeof page.shortcuts === 'string' ? JSON.parse(page.shortcuts || '[]') as unknown : page.shortcuts
    if (!Array.isArray(stored)) continue
    const kept = (stored as Row[]).filter((s) => !going.has(String(s?.link_to)) && !toApp(String(s?.link_to)))
    if (kept.length === stored.length) continue
    gone += stored.length - kept.length
    await sql`update home_page set shortcuts = ${sql.json(kept as never)} where row_id = ${page.row_id}`
  }
  if (gone) tally.set('Shortcut', gone)
  const pages = await sql`delete from home_page h where module = any(${[...new Set(defs.map((d) => d.module))]}) and updated_at = created_at
    and not exists (select 1 from home_page_link where parent = h.row_id) and not exists (select 1 from home_page_role where parent = h.row_id)
    and coalesce(shortcuts::text, '[]') in ('[]', 'null', '""')
    and not exists (select 1 from page where module = h.module) and not exists (select 1 from table_def where module = h.module)
    returning row_id`
  if (pages.length) tally.set('Home Page', pages.length)
}

/** What still uses a role the app made, in words, or null. Whatever names it anywhere keeps it. */
async function roleUse(role: string): Promise<string | null> {
  if (PLATFORM_ROLES.includes(role)) return 'It is one of Featherbase\'s own'
  const [app] = await sql`select name from installed_app
    where position(${JSON.stringify(role)} in concat(manifest::text, roles::text, waiting_grants::text)) > 0 order by name limit 1`
  if (app) return `The app ${app.name} uses it too`
  const [setting] = await sql`select app from app_setting where position(${role} in value) > 0 order by app limit 1`
  if (setting) return `A setting of the app ${setting.app} names it`
  const [policy] = await sql`select name from table_def where position(${JSON.stringify(role)} in access_policy::text) > 0 order by name limit 1`
  if (policy) return `Who may see ${policy.name} depends on it`
  for (const c of await sql`select c.parent, c.column_name, t.kind from column_def c join table_def t on t.name = c.parent
      where c.reference_table = 'Role' and c.parent <> 'Has Role' and t.data_source is null order by 1, 2`) {
    const used = c.kind === 'settings'
      ? await sql`select 1 from single_value where table_name = ${c.parent} and field = ${c.column_name} and value = ${role} limit 1`
      : await sql`select 1 from ${sql(await storedRelation(String(c.parent)))} where ${sql(String(c.column_name))} = ${role} limit 1`
    if (used.length) return `${c.parent} uses it`
  }
  return null
}

/** Stored bytes go only once the removal is committed, and only when no file record still names them. */
async function deleteBytes(urls: string[]): Promise<void> {
  await Promise.allSettled(urls.filter((url) => /^\/(?:private\/)?files\/[a-f0-9]{16}_[\w.-]+$/.test(url)).map(async (url) => {
    const kept = await sql`select 1 from file where file_url = ${url} or thumbnail_url = ${url} limit 1`
    if (!kept.length) await deleteStored(url)
  }))
}

/** Thrown to take a preview's work back. */
class TakenBack extends Error {}

/** What removing the app would do, with nothing changed. */
export function previewAppRemoval(name: string, user: string): Promise<RemovalPreview> {
  return provisionApp(name, async () => {
    let preview: RemovalPreview | undefined
    try {
      await discardingEffects(() => withTransaction(async () => {
        preview = (await carryOut(name, user)).preview
        throw new TakenBack()
      }))
    } catch (error) {
      if (!(error instanceof TakenBack)) throw error
    } finally {
      invalidateMeta()
    }
    return preview!
  })
}

/** Removes the app for good: all of what `planId`'s preview said, or nothing. */
export function removeApp(name: string, planId: string, confirm: string, user: string): Promise<Pick<RemovalPreview, 'name' | 'tables' | 'goes' | 'roles' | 'stays'>> {
  return provisionApp(name, async () => {
    if (confirm !== name) throw new AppError('ValidationError', `Type ${name} to confirm`, { confirm: `Expected ${name}` })
    try {
      const { goes, tables, roles, stays } = await afterCommitOf(() => withTransaction(async () => {
        const { preview, files } = await carryOut(name, user)
        if (preview.blockers.length) throw new AppError('ConflictError', `App ${name} can't be removed yet. ${preview.blockers.map(inOneLine).join('. ')}`)
        if (preview.planId !== planId) throw new AppError('ConflictError', 'Something has changed since that preview, so nothing was removed. Preview it again')
        await afterDocumentCommit(() => deleteBytes(files))
        return preview
      }))
      suspendRuntimeApp(name)
      return { name, tables, goes, roles, stays }
    } finally {
      invalidateMeta()
    }
  })
}
