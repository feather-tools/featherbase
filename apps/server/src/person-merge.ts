// #1952: one person's record folded into another. The closed record stays, switched off and pointing at the kept one
// (`replaced_by`); what named it as a person now names the kept one. Which columns those are comes from the person
// registry (person-registry.ts), so a new Table or column is covered without a list here. Nothing is deleted: a row the
// kept person already has, or that the database will not let move, stays on the closed record and is counted.
import { DUTY_WORD, type MergeInto, type MergePreview, type MergeSide, type MergeState, type MergeUndone } from 'shared'
import { sql, withTransaction } from './db'
import { AppError } from './errors'
import { logActivity } from './audit'
import { anyTableLinkColumns } from './any-table-link'
import { dutyRole, installedRights } from './app-rights'
import { lockWaysIn } from './identities'
import { isServiceAccountId, opaqueId } from './opaque-id'
import { getRoles, hasPermission, isPrivileged } from './permissions'
import { ownCodes } from './person-codes'
import { personLabels, readablePeople } from './person-labels'
import { classifyColumns } from './person-registry'
import { describePeople } from './person-standing'
import { PLATFORM_SCHEMA } from './platform-schema'
import { recordBeside } from './record-history'
import { sessionMayAddWayIn } from './session-context'
import { tableRelation } from './table-engine'

/** What the merge does with each person id a platform relation declares (person-registry.ts EXPLICIT). `move`: it says
 *  who holds or is to get something, so it follows the person. `stays`: it says who did something, is rebuilt, or dies
 *  with the closed record. A test fails when a declared id has no fate here. */
export const MERGE_FATE: Record<string, Record<string, 'move' | 'stays'>> = {
  // The keys themselves.
  person: { row_id: 'stays' },
  service_account: { row_id: 'stays' },
  // What a person holds, is given, or is waited on for.
  sign_in_identity: { person_id: 'move', linked_by: 'stays' },
  person_identifier: { person_id: 'move', recorded_by: 'stays', edited_by: 'stays' },
  data_scope: { person: 'move', service_account: 'stays' },
  share: { person: 'move', service_account: 'stays' },
  motherduck_account: { person: 'move' },
  introduction: { person: 'move' },
  access_request: { person: 'move', declined_by: 'stays' },
  app_role_from_org_chart: { person: 'move' },
  assignment_rule: { last_user: 'move' },
  assignment_rule_user: { user: 'move' },
  change_proposal_approver: { person: 'move' },
  comment: { asked_of: 'move' },
  conversation_follow: { person: 'move' },
  notification_log: { for_user: 'move' },
  starred_record: { person: 'move' },
  todo: { allocated_to: 'move' },
  // The role rows move by their `parent`; these two are generated from it.
  has_role: { person: 'stays', service_account: 'stays' },
  // A token acts with its owner's roles: moving one would hand a machine the merged person's wider access. They stop
  // with the closed record and work again if the merge is undone.
  access_token: { person: 'stays', service_account: 'stays' },
  agent_auth_code: { person: 'stays' },
  agent_connection: { person: 'stays' },
  password_invite: { person: 'stays', invited_by: 'stays' },
  password_reset: { user: 'stays' },
  revoked_session: { person_id: 'stays' },
  // The closed person's own view settings: the kept person has their own.
  user_settings: { user: 'stays' },
  // Rebuilt from the employee records.
  leaver_sign_in: { person: 'stays' },
  // Who did what, as it was written.
  // (#1772: the apps and jobs a person was given move too, by app_grant's `holder`: see mergeTargets.)
  app_grant: { given_by: 'stays' },
  app_level_change: { changed_by: 'stays' },
  access_approval: { person: 'stays', approved_by: 'stays' },
  access_log: { user: 'stays' },
  activity_log: { user: 'stays' },
  act_as_change: { tester: 'stays', person: 'stays' },
  act_as_session: { tester: 'stays', undone_by: 'stays' },
  app_view: { person: 'stays' },
  change_proposal: { maker: 'stays', decided_by: 'stays' },
  dataset_snapshot: { triggered_by: 'stays' },
  import_conflict: { editor: 'stays' },
  instance_settings_apply: { applied_by: 'stays' },
  motherduck_account_change: { asked_by: 'stays' },
  person_match: { decided_by: 'stays' },
  person_match_member: { person_id: 'stays' },
  person_merge: { survivor_id: 'stays', loser_id: 'stays', merged_by: 'stays', undone_by: 'stays' },
  question_pass: { from_person: 'stays', to_person: 'stays' },
  request_log: { person: 'stays', viewing_as: 'stays' },
  runtime_action_result: { caller: 'stays' },
  table_def: { archived_by: 'stays' },
  view_as_session: { tester: 'stays', person: 'stays' },
  workflow_action: { actor: 'stays' },
}

/** One column that may name a person, and the rows of it that do (`when`: only where a sibling column says so). */
interface Target { schema: string; relation: string; column: string; when?: { column: string; value: string }; table: string | null }
type Key = Record<string, unknown>
interface Moved extends Omit<Target, 'table'> { keys: Key[] }
interface Leftover { what: string; rows: number }
interface Fields { email: string | null; username: string | null }
interface Survivorship { closed: Fields; kept_before: Fields; kept_after: Fields; password: 'moved' | 'both' | 'none'; password_mark: string | null }

/** Columns that never tell two rows of one relation apart as far as a person is concerned. */
const BOOKKEEPING = ['row_id', 'id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'position', 'linked_at', 'last_used_at', 'retired_at', 'retired_by', 'retired_reason']
/** A mark that tells whether a password is still the one that was moved. It is not the password's hash and opens nothing. */
const PASSWORD_MARK = sql`md5(password_hash)`
/** Makes one change, or none of it: null when the database refuses it because the other record has its like already
 *  (a unique or exclusion rule). Anything else that goes wrong stops the merge. */
async function unlessTaken<T>(change: () => Promise<T>): Promise<T | null> {
  try {
    return await withTransaction(change)
  } catch (err) {
    if (['23505', '23P01'].includes(String((err as { code?: unknown } | null)?.code))) return null
    throw err
  }
}

/** Changes these people's addresses without losing their invitations. The database drops a person's waiting
 *  invitations when their address changes (an invitation goes to an address); a merge or its Undo moves an address
 *  between two records of one person, so the invitations stand. */
async function keepingInvitations(people: string[], change: () => Promise<void>): Promise<void> {
  const [{ waiting }] = await sql<{ waiting: string }[]>`
    select coalesce(jsonb_agg(to_jsonb(i)), '[]')::text as waiting from sign_in_identity i where person_id = any(${people}) and subject is null`
  await change()
  await sql`insert into sign_in_identity select * from jsonb_populate_recordset(null::${sql(`${PLATFORM_SCHEMA}.sign_in_identity`)}, (${waiting}::text)::jsonb) on conflict do nothing`
}

/** Every column the merge re-points, from the registry's classification of the database as it is now. */
export async function mergeTargets(): Promise<{ targets: Target[]; generated: Map<string, string[]> }> {
  const { classified } = await classifyColumns()
  const targets: Target[] = []
  const generated = new Map<string, string[]>()
  for (const c of classified) {
    const at = `${c.schema}.${c.relation}`
    if (c.generated) {
      generated.set(at, [...(generated.get(at) ?? []), c.column])
      continue
    }
    const target = { schema: c.schema, relation: c.relation, column: c.column, table: c.table }
    if (c.rule === 'declared') {
      if (c.class === 'id' && c.schema === PLATFORM_SCHEMA && MERGE_FATE[c.relation]?.[c.column] === 'move') targets.push(target)
    } else if (c.rule === 'child row parent') targets.push({ ...target, when: { column: 'parenttype', value: 'Person' } })
    // A Data column holds a person only by an app's own convention (a business role's holder): an exact id is one.
    else if (c.rule === 'Reference → Person' || c.rule === 'Data on an app Table') targets.push(target)
  }
  for (const link of await anyTableLinkColumns(sql)) {
    const [schema, relation] = (await tableRelation(link.parent)).split('.') as [string, string]
    targets.push({ schema, relation, column: link.column_name, when: { column: link.table_column, value: 'Person' }, table: link.parent })
  }
  // Who may see the closed person's record, or has it shared with them, sees the kept one: it is the one in use.
  targets.push({ schema: PLATFORM_SCHEMA, relation: 'data_scope', column: 'for_value', when: { column: 'allow_table', value: 'Person' }, table: 'Data Scope' })
  targets.push({ schema: PLATFORM_SCHEMA, relation: 'share', column: 'share_name', when: { column: 'share_table', value: 'Person' }, table: 'Share' })
  // #1772: an app or a job given to the person. Where both have a level in an app, the kept person's own stays.
  targets.push({ schema: PLATFORM_SCHEMA, relation: 'app_grant', column: 'holder', when: { column: 'holder_kind', value: 'person' }, table: null })
  // A Settings Table keeps its values in one relation, a row per field: a field that names this person follows them.
  targets.push({ schema: PLATFORM_SCHEMA, relation: 'single_value', column: 'value', table: 'Settings' })
  return { targets, generated }
}

/** Each relation's primary key columns. */
async function primaryKeys(): Promise<Map<string, string[]>> {
  const rows = await sql<{ at: string; key: string[] }[]>`
    select n.nspname || '.' || c.relname as at, array_agg(a.attname::text order by k.ord) as key
    from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
    cross join lateral unnest(i.indkey) with ordinality as k(attnum, ord)
    join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
    where i.indisprimary group by 1`
  return new Map(rows.map((r) => [r.at, r.key]))
}

/** A relation's name as words, where no Table names it: "Sign In Identity". */
const inWords = (relation: string) => relation.split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
const relationOf = (t: { schema: string; relation: string }) => sql(`${t.schema}.${t.relation}`)
const onlyWhen = (t: { when?: { column: string; value: string } }) => (t.when ? sql`and ${sql(t.when.column)} = ${t.when.value}` : sql``)
const placeOf = (t: Omit<Target, 'table'>) => [t.schema, t.relation, t.column, t.when?.column, t.when?.value].join('/')
const keyIs = (key: Key) => Object.entries(key).reduce((all, [column, value]) => sql`${all} and ${sql(column)}::text = ${String(value)}`, sql``)

/** Re-points the rows with these keys from one person to the other, and answers with the keys of those that moved. A
 *  row the database refuses (the other person has its like already) stays where it is. */
async function moveRows(t: Omit<Target, 'table'>, keys: Key[], from: string, to: string): Promise<Key[]> {
  if (!keys.length) return []
  const columns = Object.keys(keys[0]!)
  if (columns.length === 1) {
    const [column] = columns as [string]
    const all = await unlessTaken(() => sql`
      update ${relationOf(t)} set ${sql(t.column)} = ${to}
      where ${sql(t.column)} = ${from} ${onlyWhen(t)} and ${sql(column)}::text = any(${keys.map((key) => String(key[column]))})
      returning ${sql(column)}`)
    if (all) return all.map((row) => ({ [column]: row[column] }))
  }
  // One of them is taken, or the key has several columns: row by row, so the rest still move.
  const moved: Key[] = []
  for (const key of keys) {
    const done = await unlessTaken(() => sql`
      update ${relationOf(t)} set ${sql(t.column)} = ${to} where ${sql(t.column)} = ${from} ${onlyWhen(t)} ${keyIs(key)} returning 1`)
    if (done?.length) moved.push(key)
  }
  return moved
}

interface Planned { target: Target; keys: Key[]; twins: number }

/** What would move: per column, the closed person's rows that the kept person does not already have the like of. */
async function plan(closed: string, kept: string): Promise<Planned[]> {
  const [{ targets, generated }, keysOf] = await Promise.all([mergeTargets(), primaryKeys()])
  const planned: Planned[] = []
  for (const target of targets) {
    const at = `${target.schema}.${target.relation}`
    // Every relation Featherbase stores rows in has a key. One without would stop the merge here, with nothing moved.
    const key = keysOf.get(at)!.filter((column) => column !== target.column)
    const apart = [...BOOKKEEPING, target.column, ...(generated.get(at) ?? [])]
    const same = sql`md5((to_jsonb(r) - ${apart}::text[])::text)`
    const mine = await sql<({ same: string } & Key)[]>`
      select ${key.length ? sql`${sql(key)},` : sql``} ${same} as same from ${relationOf(target)} r where ${sql(target.column)} = ${closed} ${onlyWhen(target)}`
    if (!mine.length) continue
    const theirs = new Set((await sql<{ same: string }[]>`
      select distinct ${same} as same from ${relationOf(target)} r where ${sql(target.column)} = ${kept} ${onlyWhen(target)}`).map((r) => r.same))
    const moving = mine.filter((row) => !theirs.has(row.same))
    planned.push({ target, keys: moving.map(({ same: _same, ...rest }) => rest), twins: mine.length - moving.length })
  }
  return planned
}

interface PersonRow { row_id: string; full_name: string | null; email: string | null; username: string | null; enabled: boolean; built_in: boolean; replaced_by: string | null }
const nameOf = (p: PersonRow) => p.full_name?.trim() || p.email || 'This person'

async function readPeople(ids: string[], lock = false): Promise<Map<string, PersonRow>> {
  const rows = await sql<PersonRow[]>`
    select row_id, full_name, email, username, enabled, coalesce(built_in, false) as built_in, replaced_by from person
    where row_id = any(${ids}) order by row_id ${lock ? sql`for update` : sql``}`
  return new Map(rows.map((row) => [row.row_id, row]))
}

/** May this person merge people at all? The right is granted to a role; a System Manager has it. */
export const mayMerge = async (user: string) => !isServiceAccountId(user) && (await hasPermission(user, 'Person', 'merge'))

/** Why this caller may not merge or undo anything, whoever the two records are; null when they may. */
async function unfitToMerge(user: string): Promise<AppError | null> {
  if (!(await mayMerge(user))) return new AppError('PermissionError', 'You do not have the right to merge people.')
  // A merge gives a record more ways in, and an Undo switches one back on: not from a test-mode or preview sign-in (#473).
  if (!sessionMayAddWayIn()) return new AppError('PermissionError', 'Not allowed from this sign-in. Sign in again normally to merge people.')
  return null
}

/** Why these two cannot be merged by this person, as an error to throw; null when they can. */
async function refusal(user: string, closed: PersonRow | undefined, kept: PersonRow | undefined): Promise<AppError | null> {
  const no = (message: string) => new AppError('ValidationError', message)
  const unfit = await unfitToMerge(user)
  if (unfit) return unfit
  // Only records this person may open: the comparison shows what is on them.
  const readable = await readablePeople([closed?.row_id, kept?.row_id].filter((id): id is string => Boolean(id)), user)
  if (!closed || !readable.has(closed.row_id)) return new AppError('NotFoundError', 'There is no such person to merge.')
  if (!kept) return no('Pick the person whose record is to be kept.')
  if (!readable.has(kept.row_id)) return new AppError('NotFoundError', 'There is no such person to keep.')
  const beyond = await beyondThem(user, [closed.row_id, kept.row_id])
  if (beyond) return beyond
  if (closed.row_id === kept.row_id) return no('A record cannot be merged into itself.')
  if (closed.built_in || kept.built_in) return no(`${nameOf(closed.built_in ? closed : kept)} is a built-in account and cannot be merged.`)
  if (closed.replaced_by) return no(`${nameOf(closed)} has already been merged into another record.`)
  if (kept.replaced_by) return no(`${nameOf(kept)} was itself merged into another record. Merge into that one instead.`)
  if (!kept.enabled) return no(`${nameOf(kept)} is switched off. Switch it on first, or keep the other record.`)
  if (user === closed.row_id || user === kept.row_id) return no('You cannot merge your own record. Ask another manager.')
  return null
}

/** A merge gives one record the other's roles and ways in, and an Undo gives them back. So someone who is not a System
 *  Manager merges only records that hold no role they do not hold themselves: the right is then never a way to take
 *  over, or to hand out, more than they already have. Null when these records are within that. */
async function beyondThem(user: string, records: string[]): Promise<AppError | null> {
  if (await isPrivileged(user)) return null
  for (const id of records)
    if (await isPrivileged(id)) return new AppError('PermissionError', "Only a System Manager can merge a System Manager's record.")
  const [more] = await sql`
    select 1 from has_role theirs where theirs.parenttype = 'Person' and theirs.parent = any(${records})
      and not exists (select 1 from has_role mine where mine.parenttype = 'Person' and mine.parent = ${user} and mine.role = theirs.role) limit 1`
  if (more) return new AppError('PermissionError', 'One of these records holds a role you do not hold. Ask a System Manager to merge them.')
  // #1772: nor an app or a job they do not have. A level counts as the jobs it holds here, so a higher level covers a
  // lower one; one with no job counts as having the app.
  const given = await sql<{ app: string; duty: string }[]>`
    select distinct g.app, coalesce(d.duty, case when g.kind = 'duty' then g.thing else '' end) as duty
    from featherbase.app_grant g
    left join featherbase.app_level_duty d on g.kind = 'level' and d.app = g.app and d.level = g.thing
    where g.holder_kind = 'person' and g.holder = any(${records}) and (g.ends_on is null or g.ends_on >= featherbase.instance_today())`
  const held = await getRoles(user)
  const lacks = given.some(({ app, duty }) => (duty ? !held.includes(dutyRole(app, duty)) : !held.some((role) => role.startsWith(`${app}:=`))))
  return lacks ? new AppError('PermissionError', `One of these records was given an app or a ${DUTY_WORD.lower} you do not have. Ask a System Manager to merge them.`) : null
}

async function sideOf(person: PersonRow, viewer: string): Promise<MergeSide> {
  const id = person.row_id
  const [labels, codes, standing, signIns, roles, [password], [last]] = await Promise.all([
    personLabels([id], viewer),
    ownCodes([id], viewer),
    describePeople([id], { recent: true }),
    sql<{ method: string; name: string | null; waiting: boolean }[]>`
      select coalesce(m.label, i.method) as method, coalesce(i.sign_in_name, i.email, i.pending_email) as name, i.subject is null as waiting
      from sign_in_identity i left join sign_in_method m on m.row_id = i.method
      where i.person_id = ${id} and i.ended_at is null order by 1, 2`,
    sql<{ role: string }[]>`select role from has_role where parent = ${id} and parenttype = 'Person' order by role`,
    sql`select 1 from person_credential where person_id = ${id}`,
    sql<{ at: Date | null }[]>`
      select greatest((select max(last_used_at) from sign_in_identity where person_id = ${id}),
        (select max(created_at) from activity_log where "user" = ${id} and sign_in_method is not null)) as at`,
  ])
  const own = codes.get(id)
  const status = standing.get(id)?.status
  return {
    id, name: nameOf(person), label: labels.get(id) ?? null, email: person.email, username: person.username, enabled: person.enabled,
    sign_ins: [...signIns.map((s) => ({ method: s.method, name: s.name, waiting: s.waiting })), ...(password ? [{ method: 'Password', name: person.username ?? person.email, waiting: false }] : [])],
    employee_codes: own?.current ?? [],
    employee_record: Boolean(own && (own.current.length || own.withheld.length)) || status === 'current' || status === 'left',
    roles: [...new Set(roles.map((r) => r.role))],
    last_sign_in: last?.at ? new Date(last.at).toISOString() : null,
  }
}

/** Both records side by side, what would move, and which one Featherbase would keep. Changes nothing. */
export async function previewMerge(user: string, closedId: string, keptId: string): Promise<MergePreview> {
  const people = await readPeople([closedId, keptId])
  const closed = people.get(closedId)
  const kept = people.get(keptId)
  const refused = await refusal(user, closed, kept)
  if (refused && (refused.type !== 'ValidationError' || !closed || !kept)) throw refused
  const [close, keep] = await Promise.all([sideOf(closed!, user), sideOf(kept!, user)])
  const planned = refused ? [] : await plan(closedId, keptId)
  const perTable = new Map<string, { rows: number; already_there: number }>()
  for (const { target, keys, twins } of planned) {
    const what = target.table ?? inWords(target.relation)
    const so = perTable.get(what) ?? { rows: 0, already_there: 0 }
    perTable.set(what, { rows: so.rows + keys.length, already_there: so.already_there + twins })
  }
  const notes: string[] = []
  if (!refused) {
    const [bothPasswords] = await sql`select 1 from person_credential where person_id = ${closedId} and exists (select 1 from person_credential where person_id = ${keptId})`
    if (bothPasswords) notes.push(`Both have a password. ${keep.name}'s stays; the other one stops working.`)
    const [delegated] = await sql`
      select 1 from sign_in_identity i join sign_in_method m on m.row_id = i.method and m.kind = 'delegated_password'
      where i.person_id in (${closedId}, ${keptId}) and i.ended_at is null limit 1`
    if (delegated && [...close.roles, ...keep.roles].includes('System Manager'))
      notes.push(`${keep.name} will hold System Manager. An outside login does not open a System Manager's account, so that way of signing in will stop working.`)
    const narrowed = await sql<{ allow_table: string }[]>`
      select distinct allow_table from data_scope c where person = ${closedId}
        and not exists (select 1 from data_scope k where k.person = ${keptId} and k.allow_table = c.allow_table)`
    if (narrowed.length)
      notes.push(`${close.name} sees only some rows of ${narrowed.map((r) => r.allow_table).join(', ')}. After the merge ${keep.name} will be limited to those rows too.`)
    const levels = await sql<{ app: string }[]>`
      select c.app from featherbase.app_grant c join featherbase.app_grant k
        on k.holder_kind = 'person' and k.holder = ${keptId} and k.app = c.app and k.kind = 'level'
      where c.holder_kind = 'person' and c.holder = ${closedId} and c.kind = 'level' and (c.thing, c.ends_on) is distinct from (k.thing, k.ends_on) order by c.app`
    if (levels.length) {
      const titles = await Promise.all(levels.map(async ({ app }) => (await installedRights(app))?.title ?? app))
      notes.push(`Both were given ${titles.join(', ')}. ${keep.name} keeps its own level there; ${close.name}'s is not carried over.`)
    }
    const [{ tokens }] = await sql<{ tokens: number }[]>`select count(*)::int as tokens from access_token where person = ${closedId} and revoked_at is null`
    if (tokens) notes.push(`${close.name} has ${tokens} access ${tokens === 1 ? 'token' : 'tokens'}. They are not moved and stop working.`)
    if (!closed!.enabled) notes.push(`${close.name} is already switched off.`)
    const dropped = (['email', 'username'] as const).filter((field) => closed![field] && kept![field] && closed![field]!.toLowerCase() !== kept![field]!.toLowerCase())
    if (dropped.length)
      notes.push(`${close.name}'s ${dropped.map((field) => `${field === 'email' ? 'address' : 'username'} ${closed![field]}`).join(' and ')} ${dropped.length === 1 ? 'is' : 'are'} not carried over, because ${keep.name} has ${dropped.length === 1 ? 'one' : 'both'}. A password, or a first Google or Microsoft sign-in, under ${dropped.length === 1 ? 'it' : 'them'} will not find ${keep.name}.`)
  }
  return {
    close, keep, refused: refused?.message ?? null, notes,
    // The owner's rule: the record the employee record is on is the one to keep.
    suggestion: close.employee_record === keep.employee_record ? null : keep.employee_record ? 'keep' : 'swap',
    moves: [...perTable].map(([what, counts]) => ({ what, ...counts })).filter((m) => m.rows || m.already_there).sort((a, b) => a.what.localeCompare(b.what)),
  }
}

const fieldsOf = (p: PersonRow): Fields => ({ email: p.email, username: p.username })

/** Folds `closedId` into `keptId`, in one transaction (the caller's). */
export async function mergePeople(user: string, closedId: string, keptId: string): Promise<MergeInto> {
  return withTransaction(async () => {
    // One merge or link at a time, and both records held, in one order, before anything is read for the decision.
    await lockWaysIn(sql)
    const people = await readPeople([closedId, keptId], true)
    const closed = people.get(closedId)
    const kept = people.get(keptId)
    const refused = await refusal(user, closed, kept)
    if (refused) throw refused
    const moved: Moved[] = []
    let left = 0
    for (const { target: { table: _table, ...target }, keys, twins } of await plan(closedId, keptId)) {
      const done = await moveRows(target, keys, closedId, keptId)
      if (done.length) moved.push({ ...target, keys: done })
      left += twins + keys.length - done.length
    }
    // The password: the kept person's own stays. Theirs only where the kept person has none.
    const credentials = await sql<{ person_id: string; mark: string }[]>`select person_id, ${PASSWORD_MARK} as mark from person_credential where person_id in (${closedId}, ${keptId})`
    const closedPassword = credentials.find((c) => c.person_id === closedId)
    const password = !closedPassword ? 'none' : credentials.length === 2 ? 'both' : 'moved'
    if (password === 'moved') await sql`update person_credential set person_id = ${keptId} where person_id = ${closedId}`
    // The closed record gives up its address and username; the kept one takes them only where it has none.
    const after: Fields = { email: kept!.email ?? closed!.email, username: kept!.username ?? closed!.username }
    await keepingInvitations([closedId, keptId], async () => {
      await sql`update person set enabled = false, replaced_by = ${keptId}, email = null, username = null, sessions_ended_at = clock_timestamp(),
        updated_at = clock_timestamp(), updated_by = ${user} where row_id = ${closedId}`
      // Stamped whatever it took: a form of the kept record left open from before must not save over the roles that came in.
      await sql`update person set email = ${after.email}, username = ${after.username}, updated_at = clock_timestamp(), updated_by = ${user} where row_id = ${keptId}`
    })
    const survivorship: Survivorship = {
      closed: fieldsOf(closed!), kept_before: fieldsOf(kept!), kept_after: after, password,
      password_mark: password === 'moved' ? closedPassword!.mark : null,
    }
    const id = opaqueId('mrg_')
    await sql`insert into person_merge ${sql({
      id, survivor_id: keptId, loser_id: closedId, merged_by: user, loser_enabled_before: closed!.enabled,
      moved: moved as unknown as string, survivorship: survivorship as unknown as string,
    })}`
    await recordBeside(user, 'Person', closedId, { merge: { action: 'merged_into', other: keptId, merge: id } })
    await recordBeside(user, 'Person', keptId, { merge: { action: 'took_in', other: closedId, merge: id } })
    await logActivity(user, `person_merged ${closedId} into ${keptId} (${id})`.slice(0, 140))
    return { merge: id, kept: keptId, closed: closedId, moved: moved.reduce((n, m) => n + m.keys.length, 0), left }
  })
}

interface MergeRow { id: string; survivor_id: string; loser_id: string; merged_by: string; merged_at: Date; moved: Moved[]; survivorship: Survivorship; loser_enabled_before: boolean | null; undone_at: Date | null }

/** The merge that closed this record and still stands. */
async function standingMerge(closedId: string, lock = false): Promise<MergeRow | null> {
  const [row] = await sql<MergeRow[]>`
    select id, survivor_id, loser_id, merged_by, merged_at, moved, survivorship, loser_enabled_before, undone_at from person_merge
    where loser_id = ${closedId} and undone_at is null order by merged_at desc limit 1 ${lock ? sql`for update` : sql``}`
  return row ?? null
}

/** Puts back what the merge that closed this record moved, as far as it still stands as the merge left it. */
export async function undoMerge(user: string, closedId: string): Promise<MergeUndone> {
  return withTransaction(async () => {
    await lockWaysIn(sql)
    const unfit = await unfitToMerge(user)
    if (unfit) throw unfit
    const merge = await standingMerge(closedId, true)
    if (!merge) throw new AppError('ValidationError', 'There is no merge of this record to undo.')
    const keptId = merge.survivor_id
    const people = await readPeople([closedId, keptId], true)
    const closed = people.get(closedId)!
    const kept = people.get(keptId)!
    if (user === closedId || user === keptId) throw new AppError('ValidationError', 'You cannot undo a merge of your own record. Ask another manager.')
    const beyond = await beyondThem(user, [closedId, keptId])
    if (beyond) throw beyond
    // A later merge builds on this one: that one is undone first.
    if (kept.replaced_by) {
      const later = await standingMerge(keptId)
      throw new AppError('ConflictError', `${nameOf(kept)} has since been merged into another record${later ? ` (merge ${later.id})` : ''}. Undo that merge first.`)
    }
    if (closed.replaced_by !== keptId) throw new AppError('ConflictError', `${nameOf(closed)} no longer leads to ${nameOf(kept)}. This merge can no longer be undone.`)
    // The kept person has left since: an Undo would switch a record of theirs back on, with its ways in.
    if (!kept.enabled && (merge.loser_enabled_before ?? true))
      throw new AppError('ValidationError', `${nameOf(kept)} is switched off. Switch it on first; undoing the merge would switch ${nameOf(closed)} on.`)
    const leftovers: Leftover[] = []
    const notBack = (what: string, rows = 1) => { if (rows > 0) leftovers.push({ what, rows }) }
    // The closed record first: its rows cannot go back to a record that may not be changed.
    await sql`update person set replaced_by = null, enabled = ${merge.loser_enabled_before ?? true}, updated_at = clock_timestamp(), updated_by = ${user} where row_id = ${closedId}`
    const { closed: before, kept_before: keptBefore, kept_after: keptAfter, password, password_mark: mark } = merge.survivorship
    await keepingInvitations([closedId, keptId], async () => {
      for (const field of ['email', 'username'] as const) {
        if (before[field] === null) continue
        // The kept record gives back what it took, unless someone has changed it since.
        const took = keptBefore[field] === null && keptAfter[field] === before[field]
        if (took && kept[field] === before[field]) await sql`update person set ${sql(field)} = null where row_id = ${keptId}`
        const back = await unlessTaken(() => sql`update person set ${sql(field)} = ${before[field]} where row_id = ${closedId}`)
        if (!back) notBack(`the ${field === 'email' ? 'email address' : 'username'}, which another record now has`)
      }
    })
    if (password === 'moved') {
      const back = await sql`update person_credential set person_id = ${closedId}
        where person_id = ${keptId} and ${PASSWORD_MARK} = ${mark} and not exists (select 1 from person_credential where person_id = ${closedId}) returning 1`
      if (!back.length) notBack('the password, which has been changed since')
    }
    let restored = 0
    // Only into columns the merge would move today: one dropped or renamed since is counted, not guessed at.
    const still = new Set((await mergeTargets()).targets.map(placeOf))
    for (const { keys, ...target } of merge.moved) {
      const back = still.has(placeOf(target)) ? await moveRows(target, keys, keptId, closedId) : []
      restored += back.length
      notBack(inWords(target.relation), keys.length - back.length)
    }
    await sql`update person set updated_at = clock_timestamp(), updated_by = ${user} where row_id = ${keptId}`
    await sql`update person_merge set undone_at = clock_timestamp(), undone_by = ${user}, leftovers = ${leftovers as unknown as string} where id = ${merge.id}`
    await recordBeside(user, 'Person', closedId, { merge: { action: 'undone', other: keptId, merge: merge.id } })
    await recordBeside(user, 'Person', keptId, { merge: { action: 'undone', other: closedId, merge: merge.id } })
    await logActivity(user, `person_merge_undone ${closedId} from ${keptId} (${merge.id})`.slice(0, 140))
    return { merge: merge.id, kept: keptId, closed: closedId, restored, not_restored: leftovers }
  })
}


/** What a person's page needs to offer a merge or its undo. */
export async function mergeState(user: string, personId: string): Promise<MergeState> {
  const [person] = [...(await readPeople([personId])).values()]
  if (!person) throw new AppError('NotFoundError', 'There is no such person.')
  if (!(await readablePeople([personId], user)).has(personId)) throw new AppError('PermissionError', 'This record is not yours to open.')
  const may = await mayMerge(user)
  const merge = person.replaced_by ? await standingMerge(personId) : null
  const others = [...new Set([person.replaced_by, merge?.merged_by].filter((id): id is string => Boolean(id)))]
  const labels = await personLabels(others, user)
  const names = await readPeople(others)
  const named = (id: string) => ({ id, name: names.has(id) ? nameOf(names.get(id)!) : 'Unknown person', label: labels.get(id) ?? null })
  return {
    may_merge: may && !person.built_in && !person.replaced_by && user !== personId,
    merged_into: person.replaced_by ? named(person.replaced_by) : null,
    merge: merge && merge.survivor_id === person.replaced_by
      ? { id: merge.id, at: new Date(merge.merged_at).toISOString(), by: named(merge.merged_by), may_undo: may && user !== personId && user !== merge.survivor_id }
      : null,
  }
}
