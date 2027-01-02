import { AsyncLocalStorage } from 'node:async_hooks'
import { isDeepStrictEqual } from 'node:util'
import { sql } from './db'
import { viewingAs } from './view-as-context'
import { closedToActing } from './acting-tables'
import { AppError } from './errors'
import { activeApps } from './app-lifecycle'
import { isActingSystemActor } from './system-actor'
import { admittedHolding } from './mandatory-access'
import { readOnce, remembering } from './permission-reads'
import { rightsOnce } from './rights-once'
import { permissionRefusal } from './refusals'
import { NOBODYS_ROW, ownsRow, type StoredRow } from './own-rows'

// PERM-001: role resolution for a principal — a person or a service account
// (person-rename R2). Every enabled principal implicitly holds 'All';
// explicit roles come from the Has Role child rows of either kind. Person and
// service-account ids live in separate namespaces (psn_ / svc_ / built-ins),
// so the id alone names the principal.
export async function getRoles(principal: string): Promise<string[]> {
  if (principal === 'Guest') return ['Guest']
  // The server's own actor (system-actor.ts), only inside its operation.
  if (isActingSystemActor(principal)) return ['All', 'System Manager']
  // One round trip (#620, D4); getRoles runs on nearly every permission check.
  const key = JSON.stringify(['roles', principal])
  const rows = await readOnce(key, () => rightsOnce(key, () => heldRoleRows([principal])))
  return rolesFrom(rows)
}

/** #1254: getRoles for many principals at once, in one round trip: each one's roles, exactly as getRoles gives them. */
export async function getRolesMany(principals: string[]): Promise<Map<string, string[]>> {
  const roles = new Map<string, string[]>()
  const asked: string[] = []
  for (const principal of new Set(principals)) {
    if (principal === 'Guest' || isActingSystemActor(principal)) roles.set(principal, await getRoles(principal))
    else asked.push(principal)
  }
  const rows = asked.length ? await heldRoleRows(asked) : []
  const rowsOf = new Map<string, Record<string, unknown>[]>()
  for (const row of rows) {
    const principal = String(row.principal)
    const own = rowsOf.get(principal)
    if (own) own.push(row)
    else rowsOf.set(principal, [row])
  }
  for (const principal of asked) roles.set(principal, rolesFrom(rowsOf.get(principal) ?? []))
  return roles
}

/** #1970: many principals' roles read in one round trip and remembered for the pass in hand (permission-reads.ts), so
 *  that asking about each of them afterwards (getRoles) sends nothing. Outside such a pass it does nothing: each is
 *  asked when needed. */
export async function rememberRolesOf(principals: string[]): Promise<void> {
  const asked = [...new Set(principals)].filter((principal) => principal !== 'Guest' && !isActingSystemActor(principal))
  if (!remembering() || asked.length < 2) return
  const rows = await heldRoleRows(asked)
  for (const principal of asked)
    void readOnce(JSON.stringify(['roles', principal]), async () => rows.filter((row) => String(row.principal) === principal))
}

/** #1328: the roles `principal` holds itself (and everyone's roles), never one held only through an App Role
 *  Binding: what a binding may carry a role from, one level, as normal resolution allows. */
export async function directRoles(principal: string): Promise<string[]> {
  return (await heldRoleRows([principal])).filter((r) => r.app === null).map((r) => String(r.role))
}

/** The roles held directly (app null), then the app roles bound to them (#620, D4), per principal, then what was given
 *  (#1772, App Grant).
 *
 *  What was given, in force, to the principal or to a role they hold themselves: an app at a level, or one job.
 *  - A level gives the jobs it holds on this site (app_level_duty, worked out by app-rights.ts). It counts only while
 *    the app still has it: one an upgrade dropped opens nothing.
 *  - One more job counts only beside a level, in an app that has levels.
 *  - A role that was deleted gives nothing, whatever rows still name it.
 *  - The Admin is no installed app: its jobs are the platform's own roles (app null).
 *  - app:=level marks the level itself, so "has the app" is one of these roles.
 *  The role a job or a level is compiled into (app:job, app:=level) is held in no other way: ticked by hand on a person,
 *  named in the roles everyone gets, or declared by an app as its own, a role of that shape counts for nothing.
 *
 *  The reasons stand here and not in the statement: nearly every request sends it, and one of more than 4096 characters
 *  takes two trips each time (#2025, patches/postgres@4.0.0.patch; test/one-trip-sandboxed.test.ts). */
function heldRoleRows(principals: string[]) {
  return sql`
    with wanted as (select unnest(${principals}::text[]) as principal),
    held as (
      select w.principal, h.role from wanted w
      join has_role h on h.parent = w.principal and h.parenttype in ('Person', 'Service Account')
      -- #923: a person (never a service account) also holds the roles
      -- System Settings gives everyone who signs in, one per line.
      union
      -- Only a role that still exists, and never a platform role, whatever
      -- the stored text says.
      select w.principal, ro.row_id from wanted w
      join person pe on pe.row_id = w.principal
      cross join single_value s
      cross join regexp_split_to_table(s.value, E'\n') r
      join role ro on ro.row_id = btrim(r)
      where s.table_name = 'System Settings' and s.field = 'everyone_roles'
        and ro.row_id not in ${sql(PLATFORM_ROLES)})
    select principal, role, null as app from held where role !~ '^[a-z][a-z0-9_]{0,30}:'
    union all
    select distinct h.principal, b.app_role as role, b.app from app_role_binding b
    join installed_app a on a.name = b.app and a.enabled and not a.activation_pending
    join held h on h.role = b.bound_role
    where b.bound_role not in ${sql(OPEN_ROLES)}
      and b.app_role not in ${sql(PLATFORM_ROLES)}
      and b.app_role !~ '^[a-z][a-z0-9_]{0,30}:'
      and jsonb_typeof(a.manifest->'roles') = 'array' and a.manifest->'roles' ? b.app_role
    union all
    -- #1453: an app role from the org chart, while a System Manager's rule turns it on, the app still declares it
    -- may be given so, and the role is one the app created (never a same-named role it only adopted)
    select distinct w.principal, o.app_role as role, o.app from wanted w
    join app_role_from_org_chart o on o.person = w.principal
    join org_chart_role_rule r on r.app = o.app and r.app_role = o.app_role
    join installed_app a on a.name = o.app and a.enabled and not a.activation_pending
    where o.app_role not in ${sql(PLATFORM_ROLES)}
      and o.app_role !~ '^[a-z][a-z0-9_]{0,30}:'
      and jsonb_typeof(a.manifest->'orgChartRoles') = 'array' and a.manifest->'orgChartRoles' ? o.app_role
      and jsonb_typeof(a.roles) = 'array' and a.roles ? o.app_role
    union all
    -- #1772: what was given (above).
    select distinct g.principal, g.app || ':' || g.role as role, case when g.app = 'admin' then null else g.app end as app
    from (
      with reaching as (
        select w.principal, x.app, x.kind, x.thing from wanted w
        join featherbase.app_grant x on x.holder_kind = 'person' and x.holder = w.principal
        where x.ends_on is null or x.ends_on >= featherbase.instance_today()
        union
        select h.principal, x.app, x.kind, x.thing from held h
        join featherbase.app_grant x on x.holder_kind = 'role' and x.holder = h.role
        where (x.ends_on is null or x.ends_on >= featherbase.instance_today())
          and h.role not in ${sql(PLATFORM_ROLES)} and h.role !~ '^[a-z][a-z0-9_]{0,30}:'
          and exists (select 1 from role ro where ro.row_id = h.role)
      ),
      live as (
        select r.principal, r.app, r.thing from reaching r
        where r.kind = 'level' and exists (select 1 from featherbase.app_level_duty d where d.app = r.app and d.level = r.thing)
      )
      select r.principal, r.app, '=' || r.thing as role from live r
      union
      select r.principal, r.app, d.duty from reaching r
      join featherbase.app_level_duty d on d.app = r.app and d.level = r.thing and d.duty <> ''
      where r.kind = 'level'
      union
      select r.principal, r.app, r.thing from reaching r
      where r.kind = 'duty' and (
        not exists (select 1 from featherbase.app_level_duty d where d.app = r.app)
        or exists (select 1 from live l where l.principal = r.principal and l.app = r.app))
    ) g
    left join installed_app a on a.name = g.app and a.enabled and not a.activation_pending
    where g.app = 'admin' or a.name is not null
    order by principal, app nulls first, role`
}

function rolesFrom(rows: readonly Record<string, unknown>[]): string[] {
  const held = ['All', ...rows.filter((r) => r.app === null).map((r) => r.role as string)]
  // The same availability assertAppAvailable requires: enabled, not pending
  // activation, and its exact files loaded (activeApps).
  const bound = rows.filter((r) => r.app !== null && activeApps.has(String(r.app))).map((r) => r.role as string)
  return [...held, ...[...new Set(bound)].filter((role) => !held.includes(role)).sort()]
}

// #620 (D4): an app role is held through any role bound to it (App Role
// Binding), read once in a request (rights-once.ts). Only a role the app itself declares, of
// an enabled and available app, and never a platform role: a binding cannot
// hand out System Manager. One level: a role held only through a binding
// binds nothing further.
/** Roles no binding may involve as the app role: the platform's own. */
export const PLATFORM_ROLES: readonly string[] = ['Administrator', 'System Manager', 'All', 'Guest']
/** Roles no binding may carry an app role through: every signed-in person
 *  holds All, and anyone holds Guest. */
export const OPEN_ROLES: readonly string[] = ['All', 'Guest']

// PERM-002/003/009: role-based Table permissions from Permission rows.
// Administrator (and System Manager holders) bypass all checks so a fresh
// Table with no Permission rows is still manageable.
export type PermAction =
  | 'read'
  | 'write'
  | 'create'
  | 'delete'
  | 'submit'
  | 'cancel'
  | 'amend'
  | 'read_identifiers'
  // #1952: folding one person's record into another. On Person only.
  | 'merge'

// PERM-007: an own-rows grant applies only to the user's own rows (own-rows.ts).
// 'all' = unconditional grant, 'own_rows' = their own rows only, 'none' = denied.
type PermScope = 'all' | 'own_rows' | 'none'

export interface PermissionGrant {
  id: string
  scope: Exclude<PermScope, 'none'>
  columns: string[]
  /** An own-rows grant's person columns, by name: a row naming the user in one is theirs too. */
  people: string[]
}

/** A grant's Columns: the listed metadata Column ids, or the level marker
 *  that keeps following its Columns as metadata changes. An unknown rule
 *  reaches nothing. */
function columnsOf(rule: string, listed: string[]): string[] {
  if (rule === 'every') return ['*']
  if (rule === 'basic') return ['@basic']
  return rule === 'listed' ? listed : []
}

/** Resolve whole contributions, including their prerequisites. A missing or
 * cyclic prerequisite contributes nothing; it never becomes an open grant. */
export async function permissionGrants(user: string, table: string, action: PermAction, parentPermission?: string, parentColumn?: string): Promise<PermissionGrant[]> {
  return permissionGrantsHolding(await getRoles(user), table, action, parentPermission, parentColumn)
}

async function permissionGrantsHolding(roles: string[], table: string, action: PermAction, parentPermission?: string, parentColumn?: string): Promise<PermissionGrant[]> {
  // Every operation's at once (#2013): a save asks about reading and writing the same Table.
  const key = grantsKey(roles, table)
  const everyOperation = await readOnce(key, () => rightsOnce(key, () => grantRows(roles, [table])))
  const rows = everyOperation.filter((row) => row.operation === (action === 'write' ? 'update' : action))
  const active = new Map(rows.filter((row) => row.owner_app == null || activeApps.has(String(row.owner_app)))
    .map((row) => [String(row.row_id), row]))
  function resolve(id: string, seen = new Set<string>()): PermissionGrant | undefined {
    const row = active.get(id)
    if (!row || seen.has(id) || !['all', 'creator'].includes(String(row.scope_mode))) return
    seen.add(id)
    let scope: PermissionGrant['scope'] = row.scope_mode === 'creator' ? 'own_rows' : 'all'
    let people = scope === 'own_rows' ? row.people as string[] : []
    if (row.requires_permission) {
      const prerequisite = resolve(String(row.requires_permission), seen)
      if (!prerequisite) return
      if (prerequisite.scope === 'own_rows') {
        // Both must cover the row: only the people both count.
        people = scope === 'own_rows' ? people.filter((column) => prerequisite.people.includes(column)) : prerequisite.people
        scope = 'own_rows'
      }
    }
    return { id, scope, columns: columnsOf(String(row.column_rule), row.columns as string[]), people }
  }
  return rows.filter((row) => (row.parent_permission ?? undefined) === parentPermission &&
      (row.parent_column ?? undefined) === parentColumn)
    .flatMap((row) => { const grant = resolve(String(row.row_id)); return grant ? [grant] : [] })
}

export async function permissionScope(
  user: string,
  table: string,
  action: PermAction,
): Promise<PermScope> {
  return permissionScopeHolding(user, await getRoles(user), table, action)
}

const grantsKey = (roles: string[], table: string) => JSON.stringify(['grants', roles, table])

/** Every grant the roles have on the Tables, whatever its operation. */
function grantRows(roles: string[], tables: string[]) {
  return sql`
    select p.row_id, p.ref_table, p.operation, p.scope_mode, p.column_rule, p.owner_app, p.requires_permission, p.parent_permission, p.parent_column,
      coalesce(array_agg(c.target_column) filter (where c.target_column is not null), '{}') as columns,
      -- Checked on every read: a column that no longer links to a person of this Table counts for nobody.
      array(select d.column_name from featherbase.permission_column n join column_def d on d.row_id = n.target_column
        where n.parent = p.row_id and n.parentfield = 'person_columns' and d.parent = p.ref_table
          and d.column_type = 'Reference' and d.reference_table = 'Person' order by d.column_name) as people
    from permission p left join featherbase.permission_column c on c.parent = p.row_id and c.parentfield = 'columns'
    where p.ref_table in ${sql(tables)} and p.role in ${sql(roles)}
    group by p.row_id`
}

/** #1975: the grants these roles have on many Tables, read in one round trip and remembered for the pass in hand
 *  (permission-reads.ts), so that asking about each Table afterwards (permissionScope, permissionGrants) sends
 *  nothing. Outside such a pass it does nothing: each is asked when needed. */
export async function rememberGrantsOn(roles: string[], tables: string[]): Promise<void> {
  const asked = [...new Set(tables)]
  if (!remembering() || !asked.length) return
  const rows = await grantRows(roles, asked)
  for (const table of asked)
    void readOnce(grantsKey(roles, table), async () => rows.filter((row) => row.ref_table === table))
}

/** permissionScope for a principal whose roles were read already (#1254: once for many people). */
export async function permissionScopeHolding(principal: string, roles: string[], table: string, action: PermAction): Promise<PermScope> {
  // #1222: while viewing as someone, the screens offer no change. #1469: while acting, none on a Table closed to acting.
  const as = viewingAs()
  if (as && action !== 'read' && action !== 'read_identifiers' && (!as.acting || (await closedToActing(table)))) return 'none'
  if (!(await admittedHolding(roles, table))) return 'none'
  if (privilegedHolding(principal, roles)) return 'all'
  const active = await permissionGrantsHolding(roles, table, action)
  if (active.some((grant) => grant.scope === 'all')) return 'all'
  if (active.length) return 'own_rows'
  return 'none'
}

/** Whether one grant covers this stored row. */
export const coversRow = (user: string, grant: PermissionGrant, row: StoredRow): boolean =>
  grant.scope === 'all' || ownsRow(user, grant.people, row)

/** The person columns that make a row the user's own in any of their own-rows grants. */
export async function ownRowPeople(user: string, table: string, action: PermAction): Promise<string[]> {
  return [...new Set((await permissionGrants(user, table, action)).flatMap((grant) => grant.people))]
}

/** For a question about a whole list ("may they filter by this column?"): one
 *  row of each kind the user's grants reach least. What holds for all of them
 *  holds for every row they can list. */
export async function leastReachedRows(user: string, table: string, action: PermAction): Promise<StoredRow[]> {
  if ((await permissionScope(user, table, action)) !== 'own_rows') return [NOBODYS_ROW]
  const people = await ownRowPeople(user, table, action)
  return people.length ? people.map((column) => ({ [column]: user })) : [{ created_by: user }]
}

export async function hasPermission(
  user: string,
  table: string,
  action: PermAction,
): Promise<boolean> {
  return (await permissionScope(user, table, action)) !== 'none'
}

// #1661: which shares count while `fn` runs. 'none': only what roles and scopes give. 'app': those, and the
// shares an app set itself (setReaders). Everything else of an ordinary check stays as it is.
const countedShares = new AsyncLocalStorage<'none' | 'app'>()
export const countingShares = <T>(which: 'none' | 'app', fn: () => Promise<T>): Promise<T> => countedShares.run(which, fn)

// PERM-008: is this specific row shared with the user for this action? A share past its last day counts
// for nothing: `share_in_force` leaves it out (migration 0201).
export async function isSharedWith(
  user: string,
  table: string,
  name: string,
  action: 'read' | 'write',
): Promise<boolean> {
  const counted = countedShares.getStore()
  if (counted === 'none') return false
  const [row] = await sql`
    select 1 from share_in_force
    where share_table = ${table} and share_name = ${name}
      and (person = ${user} or service_account = ${user}) and ${sql(action)} = true
      ${counted === 'app' ? sql`and set_by_app` : sql``} limit 1`
  return Boolean(row)
}

/** #1661: does this person reach some row of the Table through a share still in force? They may then be told how
 *  the Table is laid out, without which no page can draw the row. It says nothing about its other rows. */
export async function hasSharedRow(user: string, table: string): Promise<boolean> {
  const [row] = await sql`
    select 1 from share_in_force where share_table = ${table} and read = true
      and (person = ${user} or service_account = ${user}) limit 1`
  return Boolean(row)
}

// For operations on a specific existing row, judged as it is stored: an
// own-rows grant must cover it.
export async function assertDocPermission(
  user: string,
  table: string,
  action: PermAction,
  row: StoredRow,
) {
  const scope = await permissionScope(user, table, action)
  if (scope === 'all') return
  if (scope === 'own_rows' && ownsRow(user, await ownRowPeople(user, table, action), row)) return
  throw await permissionRefusal(user, table, action)
}

export async function assertPermission(
  user: string,
  table: string,
  action: PermAction,
) {
  if (!(await hasPermission(user, table, action)))
    throw await permissionRefusal(user, table, action)
}

/**
 * What Tables a principal can use, for drawing the shell (#410): the Tables
 * they can read or create in, and whether they can use the Admin screens.
 * Sub-tables and dropped Tables never count (same filter as
 * /api/navigable_tables). Grants to the implicit built-in `All` role (they come
 * from apps) make a Table listable but do not by themselves earn the
 * Admin shell.
 *
 * `admin` is THE rule for "can use Admin": whoami's capability, the sign-in
 * landing and "Open Admin" all read it. It needs a Table grant of the
 * principal's own or a shared row, on any Table. ADR 0037 took down #659's
 * exception for the Tables of apps with pages of their own: an app's
 * Tables are Tables like any other, and the person's roles decide.
 */
export async function tableAccessFor(
  principal: string,
  roles: string[],
): Promise<{ readable: string[]; readableByOwnRole: string[]; ownReach: { table: string; grantApp: string | null; tableApp: string | null }[]; creatable: string[]; deletable: string[]; ownGrant: boolean; admin: boolean }> {
  const rows = await sql`
    select p.ref_table, p.role, (p.operation = 'read') as can_read, p.owner_app, d.owner_app as table_app,
      -- #432: a grant never makes a system-written Table creatable.
      -- #905: nor an archived one.
      (p.operation = 'create' and not d.system_written and d.archived_at is null) as can_create,
      -- #1273: a link's tick list unticks by deleting its row; the same guards.
      (p.operation = 'delete' and not d.system_written and d.archived_at is null) as can_delete
    from permission p
    join table_def d on d.name = p.ref_table and d.kind = 'table'
    where p.parent_permission is null and p.requires_permission is null and p.role in ${sql(roles)}
      -- Reading identifiers says nothing about using a Table: it opens no Admin.
      and p.operation not in ('read_identifiers', 'merge')`
  // A switched-off app's grants count for nothing, and nor does any grant on its Tables, which refuse.
  const on = (app: unknown) => app == null || activeApps.has(String(app))
  const active = rows.filter((r) => on(r.owner_app) && on(r.table_app))
  const names = (pick: (r: (typeof active)[number]) => boolean) =>
    [...new Set(active.filter(pick).map((r) => r.ref_table as string))].sort()
  const [shared] = await sql`
    select exists (select 1 from share_in_force
      where (person = ${principal} or service_account = ${principal}) and read = true) as any`
  const ownGrant = active.some((r) => r.role !== 'All')
  return {
    readable: names((r) => r.can_read),
    // Through a role of the principal's own, never only through All: an app open to everyone is no one's
    // in particular. The sign-in landing (#659, kept by ADR 0037) reads these two.
    readableByOwnRole: names((r) => r.can_read && r.role !== 'All'),
    ownReach: active.filter((r) => r.role !== 'All').map((r) => ({
      table: String(r.ref_table), grantApp: r.owner_app == null ? null : String(r.owner_app), tableApp: r.table_app == null ? null : String(r.table_app) })),
    creatable: names((r) => r.can_create),
    deletable: names((r) => r.can_delete),
    ownGrant,
    admin: ownGrant || shared.any === true,
  }
}

/** Administrator, or a principal of either kind holding System Manager. */
export async function isPrivileged(principal: string): Promise<boolean> {
  if (principal === 'Administrator') return true
  return privilegedHolding(principal, await getRoles(principal))
}
const privilegedHolding = (principal: string, roles: string[]) => principal === 'Administrator' || roles.includes('System Manager')

// PERM-005: map of restricted Table -> allowed row names for a principal.
// The ONLY reader of data_scope (person-rename R2): list, get, reports,
// search, export, realtime and bound sources all come here, so
// a scoped service account is narrowed exactly like a scoped person.
export async function getScopeMap(
  principal: string,
): Promise<Map<string, Set<string>>> {
  const map = new Map<string, Set<string>>()
  const key = JSON.stringify(['scopes', principal])
  const rows = await readOnce(key, () => rightsOnce(key, () => sql`
    select allow_table, for_value from data_scope
    where person = ${principal} or service_account = ${principal}`))
  for (const r of rows) {
    const key = r.allow_table as string
    if (!map.has(key)) map.set(key, new Set())
    map.get(key)!.add(r.for_value as string)
  }
  return map
}

/** #246: how a principal's Data Scope narrows one Table. `own` limits the
 *  Table's own rows; each `refs` entry limits one Reference column, where an
 *  unset value passes unless the Table requires scope. `none` means the
 *  Table requires scope on a dimension the principal has no rows for: no row
 *  is theirs. Null when nothing narrows the Table. */
export interface TableScope {
  own?: Set<string>
  refs: { column: string; table: string; allowed: Set<string>; unsetPasses: boolean }[]
  none: boolean
  /** The scoped Tables the principal has no Data Scope on (when `none`). */
  missing: string[]
}

interface ScopedTable {
  name: string
  label?: string | null
  columns: { column_name: string; column_type: string; reference_table?: string | null; reference_base?: string }[]
  scope_on?: string[] | null
  scope_required?: boolean | null
}

/** The ONE reading of a Table's scope declaration. Without `scope_on`, every
 *  Reference to a scoped Table narrows (Frappe's discovery); with it, only the
 *  named columns do. `scope_required` is fail-closed: no rows on a declared
 *  dimension means no rows, and a row naming no value on it is not theirs. */
export function tableScope(meta: ScopedTable, map: Map<string, Set<string>>): TableScope | null {
  const declared = meta.scope_on?.length ? new Set(meta.scope_on) : null
  const required = Boolean(declared && meta.scope_required)
  const scope: TableScope = { own: map.get(meta.name), refs: [], none: false, missing: [] }
  for (const f of meta.columns) {
    if (f.column_type !== 'Reference' || !f.reference_table) continue
    if (declared && !declared.has(f.column_name)) continue
    // #1021: a link to a view holds its base's rows, scoped as such.
    const dimension = f.reference_base ?? f.reference_table
    const allowed = map.get(dimension)
    if (allowed) scope.refs.push({ column: f.column_name, table: dimension, allowed, unsetPasses: !required })
    else if (required) {
      scope.none = true
      scope.missing.push(dimension)
    }
  }
  // Fail closed on a stale declaration too: a required column that is no
  // longer a Reference (its type changed) narrows to nothing, not to everything.
  if (required)
    for (const name of declared!)
      if (!meta.columns.some((f) => f.column_name === name && f.column_type === 'Reference' && f.reference_table)) {
        scope.none = true
        scope.missing.push(name)
      }
  return scope.own || scope.refs.length || scope.none ? scope : null
}

/** Could this Table narrow anyone's rows, whatever their Data Scope? Lets a
 *  reader skip the Data Scope lookup only when the answer cannot matter. */
export function requiresScope(meta: ScopedTable): boolean {
  return Boolean(meta.scope_on?.length && meta.scope_required)
}

/** #1740: said alike whatever keeps a row from someone: it never says which value, nor whether the row is there. */
export const outOfReach = (meta: { name: string; label?: string | null }): AppError =>
  new AppError('PermissionError', `This ${meta.label?.trim() || meta.name} is outside what you may work with.`)

/** Throws when a row (or its reference values) falls outside the user's permitted values. A row as they are saving it
 *  (`given`) is refused naming the value they gave; a stored one never says what it holds. */
export function checkUserPermissions(
  user: string,
  meta: ScopedTable,
  row: Record<string, unknown>,
  map: Map<string, Set<string>>,
  as: 'stored' | 'given' = 'stored',
) {
  const refused = (message: string) => as === 'given' ? new AppError('PermissionError', message) : outOfReach(meta)
  const scope = tableScope(meta, map)
  if (!scope) return
  if (scope.none)
    throw new AppError('PermissionError', `${meta.name} rows are open only to people whose Data Scope names a ${[...new Set(scope.missing)].join(' and a ')}`)
  if (scope.own && row.row_id != null && !scope.own.has(String(row.row_id)))
    throw refused(`${meta.name} ${String(row.row_id)} is outside your permitted values`)
  for (const ref of scope.refs) {
    const value = Object.hasOwn(row, ref.column) ? row[ref.column] : undefined
    if (value == null || value === '') {
      if (ref.unsetPasses) continue
      throw refused(`A ${meta.name} row must name a ${ref.table} within your permitted values`)
    }
    if (!ref.allowed.has(String(value)))
      throw refused(`${ref.table} ${String(value)} is outside your permitted values`)
  }
}

export type ColumnSelection = Set<string>
export const ALL_COLUMNS: ReadonlySet<string> = new Set(['*'])

/** Metadata Column IDs, never names or levels. With no Row this describes
 * potential visibility for metadata; Row access must still check its scope. */
export async function permittedColumns(
  user: string,
  table: string,
  action: 'read' | 'write' | 'create',
  row?: StoredRow,
): Promise<ColumnSelection> {
  if (await isPrivileged(user)) return new Set(ALL_COLUMNS)
  const grants = await permissionGrants(user, table, action)
  return new Set(grants.filter((grant) => row === undefined || coversRow(user, grant, row))
    .flatMap((grant) => grant.columns))
}

export function includesColumn(selection: ReadonlySet<string>, column: { row_id: string; tier: 'basic' | 'restricted'; rights_of?: string }): boolean {
  // @basic: every basic-level Column (a basic-level grant, or what leaves the
  // platform for nobody in particular).
  return selection.has('*') || selection.has(column.rights_of ?? column.row_id) || (selection.has('@basic') && column.tier === 'basic')
}

// Strip Columns the reader was not granted, keeping system Row metadata.
export function filterReadFields(
  columns: { row_id: string; column_name: string; tier: 'basic' | 'restricted'; rights_of?: string }[],
  selection: ReadonlySet<string>,
  row: Record<string, unknown>,
): Record<string, unknown> {
  if (selection.has('*')) return row
  const out: Record<string, unknown> = {}
  const hidden = new Set(
    columns.filter((column) => !includesColumn(selection, column)).map((column) => column.column_name),
  )
  for (const [k, v] of Object.entries(row)) if (!hidden.has(k)) out[k] = v
  return out
}

// An ordinary column outside the grant rejects the whole correction. Silently
// discarding it would report success after saving only part of the request.
/** Whether a submitted value is the stored one, whatever form each arrived
 *  in: Currency is stored as text, a Date may come back as a Date, Check as
 *  '1', and an empty field as '' or null. */
export function sameStoredValue(columnType: string | undefined, submitted: unknown, stored: unknown): boolean {
  const empty = (value: unknown) => value === undefined || value === null || value === ''
  if (empty(submitted) || empty(stored)) return empty(submitted) && empty(stored)
  if (isDeepStrictEqual(submitted, stored)) return true
  switch (columnType) {
    case 'Int': case 'Float': case 'Currency': case 'Percent':
      return Number(submitted) === Number(stored) && !Number.isNaN(Number(stored))
    case 'Check': {
      const flag = (value: unknown) => value === true || value === 1 || value === '1' || value === 'true'
      return flag(submitted) === flag(stored)
    }
    case 'Date': case 'Datetime': case 'Time': {
      const at = (value: unknown) => (value instanceof Date ? value : new Date(String(value))).getTime()
      return !Number.isNaN(at(submitted)) && at(submitted) === at(stored)
    }
    case 'JSON': {
      const parse = (value: unknown) => { try { return typeof value === 'string' ? JSON.parse(value) : value } catch { return value } }
      return isDeepStrictEqual(parse(submitted), parse(stored))
    }
    default:
      return typeof submitted !== 'object' && typeof stored !== 'object' && String(submitted) === String(stored)
  }
}

export function stripUnwritableFields(
  columns: { row_id: string; column_name: string; tier: 'basic' | 'restricted'; column_type?: string }[],
  selection: ReadonlySet<string>,
  values: Record<string, unknown>,
  stored?: Record<string, unknown>,
): Record<string, unknown> {
  if (selection.has('*')) return values
  const allowed = { ...values }
  for (const column of columns) {
    const name = column.column_name
    if (!Object.hasOwn(values, name) || includesColumn(selection, column)) continue
    // With nothing stored (a new row), only an empty value is "no change".
    if (!sameStoredValue(column.column_type, values[name], stored?.[name]))
      throw new AppError('PermissionError', `No write permission on column ${name}`)
    delete allowed[name]
  }
  return allowed
}

export async function assertSystemManager(user: string) {
  if (user === 'Administrator') return
  const roles = await getRoles(user)
  if (!roles.includes('System Manager'))
    throw new AppError('PermissionError', 'Requires the System Manager role')
}
