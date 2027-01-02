// #2010: what uses a column, shown before it is renamed, changed or removed. Each feature keeps the name of the
// columns it works on in a place of its own; this is the one place that reads them all. It refuses nothing: it shows,
// and the person decides. It runs as the person: a use in a record they may not open is not named, only that there is
// more. What a rename carries is table-rename.ts's renameColumn; each use here says whether it is carried.
import { ADMIN_APP, DUTY_WORD, MAX_RELATED_DEPTH, RELATED_OPS, appHref, checkPageHtml, namingColumn, pageHref, rowHref, tableHref } from 'shared'
import { policyColumns } from './access-policy'
import { ADMIN_DUTIES } from './admin-duties'
import { sql } from './db'
import { AppError, orWhenRefused } from './errors'
import { getBacklinks, getMeta, resolveTableName, type ColumnDef, type TableMeta } from './meta'
import { assertPermission, hasPermission, includesColumn, isPrivileged, permittedColumns } from './permissions'
import { countDocs } from './query'
import { rowTitles } from './row-titles'
import { appsUserMayOpen, installedPackageDeclarations } from './runtime-packages'
import { tableRelation } from './table-engine'
import { filterColumns, linkTargetNames, storedTable, viewsOf } from './views'

/** On a rename a use `follows` the new name, `keeps` the old one (someone changes it by hand), or the rename is `refused`. */
export type AfterRename = 'follows' | 'keeps' | 'refused'

export interface ColumnUse {
  /** What holds it, in words: "Saved view", "Email rule". */
  kind: string
  name: string
  /** What it does with the column. */
  how: string
  /** The record that holds it, when it is one. */
  record: { table: string; row_id: string } | null
  /** Where it opens, or null when this person has no page for it. */
  href: string | null
  after_rename: AfterRename
  /** Removing the column is refused while this use stands. */
  stops_removal?: true
  /** It is switched off or retired, so it does nothing now. */
  off?: true
}

export interface ColumnUses {
  table: string
  column: string
  /** The rows, of those this person may read, that hold a value; null where they can't be counted here. */
  rows: number | null
  uses: ColumnUse[]
  /** Something else uses the column that this person may not see. */
  more: boolean
  not_known: string
}

export const NOT_KNOWN = "Code that reads the column by its name can't be listed: an app's own pages, actions and jobs, a page's script, "
  + 'an address someone kept with a filter in it, and outside systems that read this Table.'

/** A use before it is asked whether this person may see it. */
interface Found extends Omit<ColumnUse, 'record' | 'href'> {
  record?: { table: string; row_id: string }
  href?: string | null
  /** Said where the record's own read does not decide; otherwise this person must be able to open the record. */
  seen?: boolean
}

interface Asked {
  user: string
  /** They run the platform (Administrator, System Manager). */
  manages: boolean
  /** The apps they may open, by name, as the app switcher lists them. */
  apps: ReadonlySet<string>
  /** The stored Table, never a view of it. */
  meta: TableMeta
  column: ColumnDef
  col: string
  /** The Table's own name and those of its views: a filter on any of them is a filter on its columns. */
  names: ReadonlySet<string>
}

const settingsOf = (table: string) => `${tableHref(table)}/settings`
const asObject = (value: unknown): Record<string, unknown> => {
  if (typeof value === 'string') try { value = JSON.parse(value) } catch { return {} }
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** A record's name: its id where that is one a person gave, else what it is. */
const named = (rowId: unknown, otherwise: string): string => (/^(?:[0-9a-f]{10,}|\d+)$/.test(String(rowId)) ? otherwise : String(rowId))

/** Whether a list's filters on the Table `on` reach the column: by name, or through a link from another Table. */
function filtersReach(asked: Asked, filters: unknown, on: string, depth = 0): boolean {
  const { names, col } = asked
  return depth <= MAX_RELATED_DEPTH && listOf(filters).some((filter) => {
    if (!Array.isArray(filter)) return false
    const [field, op, value] = filter
    if (field === col && names.has(on)) return true
    if (!(RELATED_OPS as readonly unknown[]).includes(op)) return false
    const related = asObject(value)
    const target = String(related.table ?? '')
    return (related.column === col && names.has(String(related.via ?? target)))
      || (related.parentfield === col && names.has(on))
      || filtersReach(asked, related.filters, target, depth + 1)
  })
}

/** Whether code names the column as a row's: `doc.city`, `row['city']`. */
const codeNames = (code: unknown, col: string) => new RegExp(`\\.${col}\\b|(['"\`])${col}\\1`).test(String(code ?? ''))
/** Whether a template prints it: `{{ doc.city }}` in an email, `{{ city }}` or `{{ raw.city }}` in print. */
const templateNames = (template: unknown, col: string) => new RegExp(`\\{\\{\\s*(?:doc\\.|raw\\.)?${col}\\s*\\}\\}`).test(String(template ?? ''))

/** Whether the Table's sort, search or person column names the column as it stands, settings changed here included: the
 *  definition a removal sends, and is checked on, carries that one. */
const inEffect = (meta: TableMeta, property: string, col: string): boolean =>
  (property === 'sort_column' || property === 'search_columns' || property === 'person_column') && [meta[property]].flat().includes(col)

// ---- The Table's own definition, and other Tables' ---------------------------

async function inDefinitions({ user, manages, meta, column, col }: Asked): Promise<Found[]> {
  // As stored, not as shown: an override that names the column is a record of its own (inRules).
  const [def] = await sql`select * from table_def where name = ${meta.name}`
  // The definition is checked whole when a column goes, so a setting left naming it refuses the removal.
  const own = (how: string, after_rename: AfterRename, stops = true): Found => ({
    kind: 'This Table', name: meta.label || meta.name, how, after_rename, ...(stops ? { stops_removal: true } : {}), seen: true,
    record: { table: 'Table', row_id: meta.name }, href: settingsOf(meta.name),
  })
  const names = (list: unknown) => listOf(list).includes(col)
  const layout = asObject(def.reading_presentation)
  const inId = namingColumn(def.id_pattern)?.column === col
  const found: Found[] = [
    ...(def.title_column === col ? [own('names each row', 'follows', false)] : []),
    ...(inId ? [own("makes each new row's id", 'follows')] : []),
    ...(names(def.search_columns) ? [own('search matches it', 'follows', inEffect(meta, 'search_columns', col))] : []),
    ...(def.person_column === col ? [own('says whose record each row is', 'follows', inEffect(meta, 'person_column', col))] : []),
    ...(names(def.scope_on) ? [own('Data Scope limits the rows people reach by it', 'follows')] : []),
    ...(column.tier === 'restricted' ? [own('only people given restricted columns may read it', 'follows', false)] : []),
    ...(def.sort_column === col ? [own('its list is sorted by it', 'keeps', inEffect(meta, 'sort_column', col))] : []),
    ...(String(def.correction_path ?? '').includes(`{${col}}`) ? [own('the address where a row is corrected carries it', 'keeps')] : []),
    ...(Object.values(layout).flat().includes(col) ? [own('its reading layout shows it', 'keeps')] : []),
    ...(policyColumns(def.access_policy).includes(col) ? [own('decides who may reach each row', 'refused')] : []),
  ]
  const readable = await permittedColumns(user, meta.name, 'read')
  for (const other of meta.columns) {
    const beside = (how: string): Found => ({ ...own(how, 'follows'), kind: 'Column', name: other.label || other.column_name, seen: includesColumn(readable, other) })
    if (other.needs_column === col) found.push(beside('needs it filled first'))
    if (other.table_column === col) found.push(beside('links to a row of the Table it names'))
    // #2001: a Lookup goes through it; the Table is not saved without it.
    if (other.lookup_reference === col) found.push(beside('shows a value of the row it points at'))
  }
  found.push(...await inWorkedOutColumns({ user, manages, meta, col }))
  for (const view of await viewsOf(meta.name))
    if (filterColumns(view.filters).includes(col))
      found.push({ kind: 'View', name: view.name, how: 'chooses its rows by it', after_rename: 'refused', stops_removal: true, seen: true,
        record: { table: 'Table', row_id: view.name }, href: tableHref(view.name) })
  // Other Tables' links hold a row's id and show its name: both come from a column of this one.
  if (inId || def.title_column === col)
    for (const link of await getBacklinks(meta.name)) {
      const holder = await getMeta(link.via ?? link.table)
      const linked = holder.columns.find((c) => c.column_name === link.column)
      const seen = manages || (!link.via && await hasPermission(user, link.table, 'read')
        && linked !== undefined && includesColumn(await permittedColumns(user, link.table, 'read'), linked))
      found.push({ kind: 'Link', name: link.table, seen, after_rename: 'follows', record: { table: 'Table', row_id: link.table }, href: tableHref(link.table),
        how: `its ${linked?.label || link.column} ${inId ? "holds it, as the row's id" : "shows it, as the row's name"}` })
    }
  return found
}

/**
 * #2001: the Lookups and Counts, on this Table or another, that name the column: a Lookup that shows it, a Count that
 * counts through it, a Count that filters by it. Each follows a rename (table-rename.ts). One on another Table does not
 * stop a removal, which leaves it empty for everyone: so it says that. One on this Table stops it. One is a column of its own Table: told to who
 * may read that column there.
 */
async function inWorkedOutColumns({ user, manages, meta, col }: Pick<Asked, 'user' | 'manages' | 'meta' | 'col'>): Promise<Found[]> {
  const holders = await sql<{ parent: string; column_name: string; kind: 'shows' | 'counts' | 'filters' }[]>`
    select shows.parent, shows.column_name, 'shows' as kind from column_def shows join column_def through
      on through.parent = shows.parent and through.column_name = shows.lookup_reference
    where shows.column_type = 'Lookup' and shows.lookup_column = ${col} and ${meta.name} in (through.reference_table, (select to_jsonb(v)->>'view_of' from table_def v where v.name = through.reference_table))
    union all
    select c.parent, c.column_name, case when c.count_reference = ${col} then 'counts' else 'filters' end from column_def c
    where c.column_type = 'Count' and ${meta.name} in (c.count_table, (select to_jsonb(v)->>'view_of' from table_def v where v.name = c.count_table))
      and (c.count_reference = ${col} or exists (select 1 from jsonb_array_elements(coalesce(c.count_filters, '[]'::jsonb)) f where f->>0 = ${col}))
    order by 1, 2`
  const how = { shows: 'shows it', counts: 'counts the rows that point there through it', filters: 'counts only the rows it chooses' }
  const found: Found[] = []
  for (const { parent, column_name, kind } of holders) {
    const holder = await getMeta(parent)
    const held = holder.columns.find((c) => c.column_name === column_name)
    if (!held) continue
    // On this Table itself the Table is not saved without the column, so the removal is refused.
    const own = parent === meta.name
    found.push({ kind: kind === 'shows' ? 'Lookup' : 'Count', name: parent, after_rename: 'follows', ...(own ? { stops_removal: true as const } : {}),
      how: `its ${held.label || column_name} ${how[kind]}${own ? '' : '; removing the column leaves that empty for everyone'}`,
      seen: manages || (await hasPermission(user, parent, 'read') && includesColumn(await permittedColumns(user, parent, 'read'), held)),
      record: { table: 'Table', row_id: parent }, href: settingsOf(parent) })
  }
  return found
}

// ---- Lists, reports and dashboards -------------------------------------------

async function inLists(asked: Asked): Promise<Found[]> {
  const { user, manages, apps, meta, col, names } = asked
  const found: Found[] = []
  const views = await sql`select row_id, ref_table, label, filters, shared, created_by, retired_at from saved_view where strpos(filters::text, ${col}) > 0`
  for (const view of views) {
    const on = String(view.ref_table)
    if (!filtersReach(asked, view.filters, on)) continue
    found.push({ kind: 'Saved view', name: String(view.label), how: 'filters by it', after_rename: 'keeps', ...(view.retired_at ? { off: true as const } : {}),
      // As the list offers them: one's own and the shared ones, on a Table one may read. Who manages sees them all.
      seen: manages || ((view.shared || view.created_by === user) && await hasPermission(user, on, 'read')),
      record: { table: 'Saved View', row_id: String(view.row_id) },
      // The record is the platform's; everyone else opens the list as the view shows it.
      ...(manages ? {} : { href: `${tableHref(on)}?filters=${encodeURIComponent(JSON.stringify(view.filters))}` }) })
  }

  const defaults = await sql`select distinct on (ref_table, page) page, settings from table_view_default
    where ref_table in ${sql([...names])} order by ref_table, page, created_at desc, row_id desc`
  let titles: Map<string, string> | undefined
  for (const { page, settings } of defaults) {
    const { shownCols, hiddenCols, sort, group } = asObject(settings)
    if (![...listOf(shownCols), ...listOf(hiddenCols), asObject(sort).field, group].includes(col)) continue
    const use = { kind: 'Default view', how: 'shows, hides, groups or sorts by it', after_rename: 'keeps' as const }
    if (!page) { found.push({ ...use, name: `${meta.label || meta.name}'s list`, seen: true, href: tableHref(meta.name) }); continue }
    // A page is kept as "<app>:<its list's name>", with no address: the app is as near as a link can come.
    const [app = '', ...list] = String(page).split(':')
    titles ??= new Map((await installedPackageDeclarations()).map(({ manifest }) => [manifest.name, manifest.title]))
    found.push({ ...use, name: `The list "${list.join(':')}" in ${titles.get(app) ?? app}`, seen: manages || apps.has(app), href: apps.has(app) ? appHref(app) : null })
  }

  // A person's own choices are theirs: counted for who manages, never said whose.
  const choices = await sql`select "user" = ${user} as mine from user_settings where table_name in ${sql([...names])}
    and jsonb_path_exists(settings - 'layout' - 'status', '$.** ? (@ == $c)', jsonb_build_object('c', ${col}::text))`
  const mine = choices.some((choice) => choice.mine)
  const others = choices.filter((choice) => !choice.mine).length
  const kept = { kind: 'List choices', how: 'arranged the list with it', after_rename: 'keeps' as const, href: null }
  if (mine) found.push({ ...kept, name: 'You', seen: true })
  if (others) found.push({ ...kept, name: others === 1 ? '1 other person' : `${others} other people`, seen: manages })

  const reports = await sql`select row_id, ref_table, config, retired_at from report where config is not null`
  const reportOn = new Map(reports.map((report) => [String(report.row_id), String(report.ref_table)]))
  for (const report of reports) {
    const config = asObject(report.config)
    const on = String(report.ref_table)
    const shows = names.has(on) && (listOf(config.columns).includes(col) || config.group_by === col)
    if (shows || filtersReach(asked, config.filters, on))
      found.push({ kind: 'Report', name: named(report.row_id, `Report on ${on}`), how: shows ? 'shows or groups by it' : 'filters by it', after_rename: 'keeps',
        ...(report.retired_at ? { off: true as const } : {}), record: { table: 'Report', row_id: String(report.row_id) } })
  }
  for (const board of await sql`select row_id, label, config, retired_at from dashboard where strpos(config::text, ${col}) > 0`) {
    const config = asObject(board.config)
    const uses = [...listOf(config.cards), ...listOf(config.charts)].map(asObject).some((part) => {
      const on = part.report ? reportOn.get(String(part.report)) ?? '' : String(part.table ?? '')
      return (names.has(on) && [part.group_by, part.label_field, part.value_field].includes(col)) || filtersReach(asked, part.filters, on)
    })
    if (uses) found.push({ kind: 'Dashboard', name: String(board.label ?? '').trim() || named(board.row_id, 'Dashboard'), how: 'counts or draws by it', after_rename: 'keeps',
      ...(board.retired_at ? { off: true as const } : {}), record: { table: 'Dashboard', row_id: String(board.row_id) } })
  }
  return found
}

// ---- Rules, scripts and print formats ----------------------------------------

/** What an email rule, a workflow and the rest do with the column, or null when they don't name it. */
type Reads = (row: Record<string, unknown>) => string | null

async function inRules({ meta, col, names }: Asked): Promise<Found[]> {
  const on = sql([...names])
  const conditions = await sql`select t.parent, t.condition from workflow_transition t join workflow w on w.row_id = t.parent
    where t.parenttype = 'Workflow' and w.ref_table in ${on}`
  const sources: { kind: string; table: string; rows: Promise<readonly Record<string, unknown>[]>; reads: Reads }[] = [
    { kind: 'Workflow', table: 'Workflow', rows: sql`select *, not is_active as off from workflow where ref_table in ${on}`,
      reads: (row) => (String(row.state_field ?? '').trim() || 'workflow_state') === col ? "keeps each row's state in it"
        : conditions.some((c) => c.parent === row.row_id && codeNames(c.condition, col)) ? 'a step depends on it' : null },
    { kind: 'Assignment rule', table: 'Assignment Rule', rows: sql`select *, disabled as off from assignment_rule where ref_table in ${on}`,
      reads: (row) => String(row.assign_to_field ?? '').trim() === col ? 'writes who is assigned into it' : codeNames(row.assign_condition, col) ? 'assigns by it' : null },
    { kind: 'Email rule', table: 'Email Rule', rows: sql`select *, not enabled as off from email_rule where ref_table in ${on}`,
      reads: (row) => row.condition_field === col ? 'sends by its value'
        : [row.recipient, row.subject, row.message].some((text) => templateNames(text, col)) ? 'writes it in the email' : null },
    { kind: 'Deadline rule', table: 'Service Level Agreement', rows: sql`select *, not enabled as off,
        exists (select 1 from workflow w where w.ref_table = s.ref_table and w.is_active) as by_workflow from service_level_agreement s where ref_table in ${on}`,
      reads: (row) => (String(row.priority_field ?? '').trim() || 'priority') === col ? 'sets the deadline by it'
        : ['response_by', 'resolution_by', 'sla_status'].includes(col) ? 'keeps the deadline in it'
          : col === 'status' && row.fulfilled_states && !row.by_workflow ? 'tells by it whether a row is done' : null },
    { kind: 'Server script', table: 'Server Script', rows: sql`select *, not enabled as off from server_script where ref_table in ${on}`,
      reads: (row) => codeNames(row.script, col) ? 'its code names it' : null },
    { kind: 'Client script', table: 'Client Script', rows: sql`select *, not enabled as off from client_script where ref_table in ${on}`,
      reads: (row) => codeNames(row.script, col) ? 'its code names it' : null },
    { kind: 'Print format', table: 'Print Format', rows: sql`select *, false as off from print_format where ref_table in ${on}`,
      reads: (row) => templateNames(row.template, col) ? 'prints it' : null },
    { kind: 'Custom field', table: 'Custom Field', rows: sql`select *, false as off from custom_field where dt in ${on} and column_name = ${col}`,
      reads: () => 'adds the column to this Table' },
  ]
  const found = (await Promise.all(sources.map(async ({ kind, table, rows, reads }) => (await rows).flatMap((row): Found[] => {
    const how = reads(row)
    return how ? [{ kind, name: named(row.row_id, `${kind} on ${meta.label || meta.name}`), how, after_rename: 'keeps',
      ...(row.off || row.retired_at ? { off: true } : {}), record: { table, row_id: String(row.row_id) } }] : []
  })))).flat()

  for (const set of await sql`select * from metadata_override where table_name in ${on} and retired_at is null`) {
    const record = { table: 'Metadata Override', row_id: String(set.row_id) }
    const property = String(set.property)
    if (set.column_name === col)
      found.push({ kind: 'Setting', name: `${meta.label || meta.name}: ${property}`, how: `sets its ${property} here`, after_rename: 'follows', record })
    else if (!set.column_name && /_columns?$/.test(property) && String(set.value).split(/[,\n]/).map((name) => name.trim()).includes(col))
      found.push({ kind: 'Setting', name: `${meta.label || meta.name}: ${property}`, how: 'names it', record,
        ...(inEffect(meta, property, col) ? { stops_removal: true } : {}),
        after_rename: ['search_columns', 'person_column'].includes(property) ? 'follows' : 'keeps' })
  }
  return found
}

// ---- Who may do what ---------------------------------------------------------

async function inAccess({ manages, column, meta, col }: Asked): Promise<Found[]> {
  // A permission names a column by its id, which a rename leaves alone.
  const rows = await sql`select p.row_id, p.role, p.operation, p.parent_column = ${column.row_id} as nested,
      bool_or(c.parentfield = 'person_columns') as person
    from permission p left join featherbase.permission_column c on c.parent = p.row_id and c.target_column = ${column.row_id}
    where (c.row_id is not null or p.parent_column = ${column.row_id})
      -- #1772: a grant compiled from a job (app:job) is no record anyone keeps: the job or the app's rule is said instead.
      and p.role !~ '^[a-z][a-z0-9_]{0,30}:'
    group by p.row_id order by p.role, p.operation`
  const jobs = ADMIN_DUTIES.flatMap((duty): Found[] => {
    const how = duty.columns[meta.name]?.includes(col) ? 'lets its holders change it' : duty.readable?.[meta.name]?.includes(col) ? 'lets its holders read it' : null
    return how ? [{ kind: DUTY_WORD.one, name: duty.name, how, after_rename: 'keeps', seen: manages, href: `/featherbase/admin/access/app/${ADMIN_APP}` }] : []
  })
  return rows.map((row): Found => ({ kind: 'Permission', name: `${row.role} may ${row.operation} ${meta.label || meta.name}`, after_rename: 'follows',
    how: row.person ? 'a row is theirs when it names them' : row.nested ? 'reaches the rows inside it' : 'lists it among the columns they reach',
    record: { table: 'Permission', row_id: String(row.row_id) } })).concat(jobs)
}

// ---- Apps and pages ----------------------------------------------------------

async function inApps(asked: Asked): Promise<Found[]> {
  const { manages, apps, col, names } = asked
  const found: Found[] = []
  for (const { manifest } of await installedPackageDeclarations()) {
    const say = (how: string) => found.push({ kind: 'App', name: manifest.title, how, after_rename: 'keeps',
      seen: manages || apps.has(manifest.name), href: manages ? '/featherbase/admin/apps' : appHref(manifest.name) })
    const has = (columns: readonly unknown[] | undefined) => Boolean(columns?.includes(col))
    const of = <T>(byTable: Record<string, T> | undefined): T[] => Object.entries(byTable ?? {}).flatMap(([table, value]) => (names.has(table) ? [value] : []))

    if (manifest.tables.some((table) => names.has(table.name) && table.columns.some((c) => c.column_name === col))) say('declares it, so its code may read it')
    if (manifest.datasets?.some((set) => set.store !== 'json' && names.has(`${manifest.name}.${set.name}`) && set.columns.some((c) => c.name === col))) say('fills it from its dataset')
    if (of(manifest.baseTables?.read).some(has)) say('reads it')
    if (of(manifest.baseTables?.propose).some((p) => has([...p.columns, ...p.stamp, p.startsOn, p.endsOn]))) say('proposes changes to it')
    if (manifest.scopedTables?.some((t) => names.has(t.table) && has([...t.keys, ...Object.values(t.filters)]))) say('limits the rows people reach by it')
    if (manifest.areas?.some((area) => area.levels.some((level) => names.has(level.table)
      && (level.title === col || level.parent === col || filtersReach(asked, level.filters, level.table))))) say('draws its areas by it')
    // #1772: what the app says of it in its jobs and actions.
    if (of(manifest.rights?.onlyByActions).some(has)) say('lets only its actions set it')
    if (Object.values(manifest.rights?.actions ?? {}).some((action) => action.on && names.has(action.on) && Object.hasOwn(action.when ?? {}, col))) say('shows its buttons by it')
    const checking = [...Object.entries(manifest.actions && 'operations' in manifest.actions ? manifest.actions.operations : {}), ...Object.entries(manifest.reads?.operations ?? {})]
      .filter(([, operation]) => factsIn(operation).some((fact) => names.has(fact.table) && has(fact.columns))).map(([name]) => name)
    if (checking.length) say(`checks who may run ${checking.join(', ')} by it`)
  }
  for (const page of await sql`select row_id, title, status, html, draft_html from page where retired_at is null`) {
    const uses = (html: unknown) => typeof html === 'string' && checkPageHtml(html).columns.some((c) => names.has(c.table) && c.column === col)
    const live = uses(page.html)
    if (live || uses(page.draft_html))
      found.push({ kind: 'Page', name: String(page.title), how: live ? 'places it on the page' : 'places it in its draft', after_rename: 'keeps',
        // As pages.ts opens them: a published page for anyone, a draft for who may build.
        seen: manages || (live && page.status === 'Published'),
        record: { table: 'Page', row_id: String(page.row_id) }, href: pageHref(String(page.row_id)) })
  }
  return found
}

/** The facts an operation's checks read: `{ table, columns }`, in its scope or its authorization. */
function factsIn(operation: object): { table: string; columns: string[] }[] {
  return Object.values(operation).flatMap((part) => (part && typeof part === 'object' && Array.isArray((part as { facts?: unknown }).facts)
    ? (part as { facts: { table: string; columns: string[] }[] }).facts : []))
}

// ---- Imports, copies and the glossary ----------------------------------------

interface SyncRule {
  master_table: string
  link: { table: string } & Record<string, string | undefined>
  columns: Record<string, { source: string }>
  inactive?: { column: string }
}

async function inImports({ user, manages, meta, column, col }: Asked): Promise<Found[]> {
  const found: Found[] = []
  const [copy] = await sql`select data_source, source_schema, source_table, key_column from featherbase.table_copy where target_table = ${meta.name}`
  if (copy?.key_column === col)
    found.push({ kind: 'Copy', name: [copy.source_schema, copy.source_table].filter(Boolean).join('.') || meta.name, how: 'matches each row by it', after_rename: 'follows',
      seen: manages, href: settingsOf(meta.name) })
  for (const { copied_table, rule } of await sql<{ copied_table: string; rule: SyncRule }[]>`select copied_table, rule from featherbase.master_sync`) {
    const how = rule.master_table === meta.name && (Object.hasOwn(rule.columns, col) || rule.inactive?.column === col) ? 'fills it'
      : rule.link.table === meta.name && ['system_column', 'key_column', 'master_column', 'kind_column'].some((key) => rule.link[key] === col) ? 'finds each row by it'
        : copied_table === meta.name && Object.values(rule.columns).some((spec) => spec.source === col) ? `copies it into ${rule.master_table}` : null
    if (how) found.push({ kind: 'Data sync', name: `${copied_table} into ${rule.master_table}`, how, after_rename: 'follows',
      seen: await hasPermission(user, copied_table, 'read') && await hasPermission(user, rule.master_table, 'read'),
      record: { table: 'Table', row_id: copied_table }, href: tableHref(copied_table) })
  }
  if (meta.data_source)
    found.push({ kind: 'Data source', name: meta.data_source, how: `reads ${column.source_column || col} of ${meta.external_table}`, after_rename: 'refused',
      record: { table: 'Data Source', row_id: meta.data_source } })
  const [run] = await sql`select row_id, file_name from import_log where ref_table = ${meta.name} and key_column = ${col} and reverted_at is null
    order by created_at desc limit 1`
  if (run) found.push({ kind: 'Import', name: String(run.file_name ?? '').trim() || 'A file', how: 'the last file matched to rows by it; the next one will name it too',
    after_rename: 'keeps', record: { table: 'Import Log', row_id: String(run.row_id) } })
  for (const term of await sql`select distinct g.row_id, g.term, g.retired_at from glossary_link l join glossary_term g on g.row_id = l.parent
    where l.parenttype = 'Glossary Term' and l.link_table = ${meta.name} and l.link_column = ${col}`)
    found.push({ kind: 'Glossary term', name: String(term.term), how: 'explains it', after_rename: 'follows', ...(term.retired_at ? { off: true as const } : {}),
      record: { table: 'Glossary Term', row_id: String(term.row_id) } })
  return found
}

/** How many of the rows this person may read hold a value, retired ones too. */
async function rowsHolding({ user, manages, meta, column, col }: Asked): Promise<number | null> {
  // An outside database is not asked: it may be slow, and its columns are not renamed or removed here.
  if (meta.kind === 'settings' || meta.data_source || ['Section Break', 'Column Break'].includes(column.column_type)) return null
  if (column.column_type === 'Sub-table') {
    if (!manages || !column.row_table) return null
    const [{ n }] = await sql`select count(distinct parent)::int as n from ${sql(await tableRelation(column.row_table))}
      where parenttype = ${meta.name} and parentfield = ${col}`
    return n as number
  }
  return orWhenRefused(() => countDocs(meta.name, [column.column_type === 'Check' ? [col, '=', true] : [col, 'is not blank', '']], user, { withRetired: true }), () => null)
}

/** What uses `column` of `table`, as far as this person may see. They must read the Table and the column. */
export async function whatUsesColumn(table: string, col: string, user: string): Promise<ColumnUses> {
  const meta = await getMeta(await storedTable(await resolveTableName(table)))
  await assertPermission(user, meta.name, 'read')
  const column = meta.columns.find((c) => c.column_name === col)
  if (!column || !includesColumn(await permittedColumns(user, meta.name, 'read'), column))
    throw new AppError('NotFoundError', `${meta.name} has no column ${col}`)
  const asked: Asked = { user, manages: await isPrivileged(user), apps: await appsUserMayOpen(user), meta, column, col, names: new Set(await linkTargetNames(meta.name)) }

  const found = (await Promise.all([inDefinitions, inLists, inRules, inAccess, inApps, inImports].map((kind) => kind(asked)))).flat()
  // One question for every record whose own read decides: the list's own rule, asked once per Table.
  const openable = new Set((await rowTitles(user, found.flatMap((use) => (use.seen === undefined && use.record ? [use.record] : []))))
    .map((row) => `${row.table}\u0000${row.row_id}`))
  const seen = (use: Found) => use.seen ?? (use.record !== undefined && openable.has(`${use.record.table}\u0000${use.record.row_id}`))
  return {
    table: meta.name,
    column: col,
    rows: await rowsHolding(asked),
    uses: found.filter(seen).map(({ seen: _seen, record, href, ...use }) => ({
      ...use, record: record ?? null, href: href !== undefined ? href : record ? rowHref(record.table, record.row_id) : null,
    })),
    more: !found.every(seen),
    not_known: NOT_KNOWN,
  }
}
