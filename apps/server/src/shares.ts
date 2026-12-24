import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { rowDisplayTitle, type RecordShare, type RecordShares, type ShareMay, type SharingEntry } from 'shared'
import { actionTransaction, afterDocumentCommit } from './action-transaction'
import { actorNames, namesFor } from './actor-names'
import { appOperation } from './app-lifecycle'
import { logActivity } from './audit'
import { sql } from './db'
import { getDoc, rowCapabilities } from './document'
import { AppError } from './errors'
import { getMeta, type TableMeta } from './meta'
import { enabledPeople } from './people-directory'
import { countingShares, isSharedWith } from './permissions'
import { personLabels } from './person-labels'
import { publishUserEvent } from './realtime'
import { ROW_ATTACHED_TABLES, seesEveryColumn } from './row-readers'
import { readsRow } from './runtime-mail'
import { isSecurityTable } from './security-tables'
import { NOBODYS_ROW, type StoredRow } from './own-rows'
import { storedTable } from './views'
import { NOT_WHILE_ACTING, viewingAs } from './view-as-context'

// #1661: one person gives one person one record. Who may, and how much, is decided here each time, by opening
// the record as the giver with every share a person gave left out: whoever still opens it may share it, so a
// share stops with the person it was given to. What a share opens is decided where every record is opened
// (isSharedWith), from the shares in force.
//
// Share is access data: the save path takes a change to it only from a System Manager, however it is called.
// So the shares are written here, after this file's own checks, as setReaders writes an app's.

interface RowRef { table: string; row_id: string }
/** The most they may give, and whether they may edit the record, which lets them take back anyone's share of it. */
interface Give { may: ShareMay | null; edits?: boolean; why?: string }

const ref = { table: z.string().min(1).max(140), row_id: z.string().min(1).max(140) }
const may = z.enum(['view', 'edit'])
const endsOn = z.iso.date().nullable()
const giveSchema = z.object({ ...ref, person: z.string().min(1).max(140), may, ends_on: endsOn.default(null) })
const changeSchema = z.object({ may: may.optional(), ends_on: endsOn.optional() })

function parse<T extends z.ZodType>(schema: T, body: unknown, expected: string): z.output<T> {
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new AppError('ValidationError', `Expected ${expected}`)
  return parsed.data
}

/** The Tables whose rows a person may share: ordinary stored ones. Not access data, nor what hangs on another row. */
async function shareable(meta: TableMeta): Promise<boolean> {
  return meta.kind === 'table' && !meta.data_source && !ROW_ATTACHED_TABLES.has(meta.name)
    && meta.name !== 'Table' && meta.name !== 'Column' && !(await isSecurityTable(meta.name))
}

const HIDDEN = 'Part of this record is hidden from you, and a person it is shared with would see all of it. So you can’t share it.'
const VIEW_ONLY = 'You can view this record but not change all of it, so you can share it only for viewing.'
const APP_KEEPS = 'This record is changed through its app, so you can share it only for viewing.'

/** The most `user` may give on a record they opened; never counting a share a person gave them. */
async function mayGive(user: string, meta: TableMeta, rowId: string): Promise<Give> {
  // Nothing is given while viewing or acting as someone.
  if (viewingAs()) return { may: null, why: NOT_WHILE_ACTING }
  if (!(await shareable(meta))) return { may: null, why: 'Records of this kind can’t be shared.' }
  const opens = await readsRow(user, meta.name, rowId)
  // An app that names who reads a record keeps its changes to its own actions too, so to edit would be an empty promise.
  const [kept] = await sql`select 1 from share_in_force where share_table = ${meta.name} and share_name = ${rowId} and set_by_app limit 1`
  return countingShares('app', async () => {
    if (!(await readsRow(user, meta.name, rowId))) return { may: null, why: opens ? 'This record was shared with you, so you can’t share it with anyone else.' : 'You can’t open this record any more, so you can’t share it.' }
    const stored = await storedRow(meta, rowId)
    // A share an app gave shows every column, as every share does.
    if (!(await isSharedWith(user, meta.name, rowId, 'read')) && !(await seesEveryColumn(user, meta, stored)))
      return { may: null, why: HIDDEN }
    const edits = (await rowCapabilities(meta.name, rowId, user)).write && await seesEveryColumn(user, meta, stored, 'write')
    return edits && kept ? { may: 'view', edits, why: APP_KEEPS } : { may: edits ? 'edit' : 'view', edits }
  })
}

/** Whether a share would give this person nothing: they already see all of the record, or already change all of it. */
async function hasAlready(person: string, meta: TableMeta, rowId: string, asked: ShareMay): Promise<boolean> {
  if (!(await readsRow(person, meta.name, rowId))) return false
  const action = asked === 'edit' ? 'write' as const : 'read' as const
  if (action === 'write' && !(await rowCapabilities(meta.name, rowId, person)).write) return false
  return await isSharedWith(person, meta.name, rowId, action) || seesEveryColumn(person, meta, await storedRow(meta, rowId), action)
}

async function creatorOf(meta: TableMeta, rowId: string): Promise<string> {
  const doc = await rawRow(meta, rowId)
  return String(doc?.created_by ?? '')
}
/** The row as stored, for a judgement of whose it is; a row that is gone is nobody's. */
const storedRow = async (meta: TableMeta, rowId: string): Promise<StoredRow> => (await rawRow(meta, rowId)) ?? NOBODYS_ROW
async function rawRow(meta: TableMeta, rowId: string) {
  const { tableRelation } = await import('./table-engine')
  const [row] = await sql`select * from ${sql(await tableRelation(meta.name))} where ${sql(meta.row_key)} = ${rowId}`
  return row
}

const today = async () => String((await sql`select featherbase.instance_today()::text as day`)[0]!.day)

interface ShareRow { row_id: string; person: string; write: boolean | null; ends_on: string | null; created_by: string; created_at: Date; set_by_app: boolean }
const givenShares = (table: string, rowId: string) => sql<ShareRow[]>`
  select row_id, person, write, ends_on::text as ends_on, created_by, created_at, set_by_app from share_in_force
  where share_table = ${table} and share_name = ${rowId} and person is not null and read
  order by created_at, row_id`
const level = (row: Pick<ShareRow, 'write'>): ShareMay => (row.write ? 'edit' : 'view')

/** Who a record is shared with and what the asker may do about it. Refused as opening the record is. */
export async function recordShares(user: string, asked: RowRef): Promise<RecordShares> {
  const table = await storedTable(asked.table)
  await getDoc(table, asked.row_id, user)
  const meta = await getMeta(table)
  const give = await mayGive(user, meta, asked.row_id)
  const all = await givenShares(table, asked.row_id)
  const own = give.may ? [] : all.filter((row) => row.person === user && !row.set_by_app)
  // An asker who opens it by a role of their own, or by its app, reads no "shared with you".
  const opensAnyway = own.length > 0 && await countingShares('app', () => readsRow(user, table, asked.row_id))
  const strongest = opensAnyway ? undefined : own.find((row) => row.write) ?? own[0]
  // Only someone who may share it is told who else has it.
  const listed = give.may ? all.filter((row) => !row.set_by_app) : []
  const maker = give.may ? await creatorOf(meta, asked.row_id) : ''
  const already: { person: string; why: RecordShares['already'][number]['why'] }[] = []
  if (maker && await isPerson(maker) && await countingShares('none', () => readsRow(maker, table, asked.row_id)))
    already.push({ person: maker, why: 'made it' })
  for (const row of give.may ? all : [])
    if (row.set_by_app && !already.some((a) => a.person === row.person)) already.push({ person: row.person, why: 'named by its app' })
  const names = await namesFor(user, [...listed.map((row) => row.created_by), ...(strongest ? [strongest.created_by] : [])],
    [...listed.map((row) => row.person), ...already.map((a) => a.person)])
  const named = (id: string) => names.get(id) ?? 'Unknown person'
  const labels = await personLabels(listed.map((row) => row.person), user)
  const shared = (row: ShareRow) => ({ may: level(row), ends_on: row.ends_on, shared_by: row.created_by, shared_by_name: named(row.created_by), shared_at: new Date(row.created_at).toISOString() })
  return {
    may_give: give.may,
    ...(give.why === HIDDEN ? { why: HIDDEN } : {}),
    table_label: meta.label || meta.name,
    today: await today(),
    shares: listed.map((row): RecordShare => ({
      id: row.row_id, person: row.person, name: named(row.person), ...(labels.get(row.person) ? { label: labels.get(row.person)! } : {}),
      ...shared(row), may_change: give.edits === true || row.created_by === user,
    })),
    already: already.map((a) => ({ ...a, name: named(a.person) })),
    mine: strongest ? shared(strongest) : null,
  }
}

const isPerson = async (id: string) => (await sql`select 1 from person where row_id = ${id} and enabled and replaced_by is null and not coalesce(built_in, false)`).length > 0

function assertOneself(): void {
  if (viewingAs()) throw new AppError('PermissionError', NOT_WHILE_ACTING)
}
/** One change at a time to who has a record, so two tabs never give one person two shares. */
const lockShares = (table: string, rowId: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`share:${table}:${rowId}`}, 1661))`

async function assertDay(day: string | null): Promise<void> {
  if (day && day < await today()) throw new AppError('ValidationError', 'Choose today or a later day', { ends_on: 'It has passed' })
}
function assertMayGive(give: Give, asked: ShareMay): void {
  if (!give.may) throw new AppError('PermissionError', give.why!)
  if (asked === 'edit' && give.may !== 'edit') throw new AppError('PermissionError', give.why ?? VIEW_ONLY)
}

/** Share a record with a person, who is told. */
export function giveShare(user: string, body: unknown): Promise<{ id: string }> {
  assertOneself()
  const asked = parse(giveSchema, body, '{ table, row_id, person, may: "view" | "edit", ends_on?: "YYYY-MM-DD" }')
  return appOperation(() => actionTransaction(async () => {
    const table = await storedTable(asked.table)
    await getDoc(table, asked.row_id, user)
    const meta = await getMeta(table)
    await lockShares(table, asked.row_id)
    assertMayGive(await mayGive(user, meta, asked.row_id), asked.may)
    await assertDay(asked.ends_on)
    if (asked.person === user) throw new AppError('ValidationError', 'You already have this record', { person: 'Choose someone else' })
    // Found as the giver finds people: someone they may not look up is no one they can name.
    if (!(await enabledPeople([asked.person], user)).length) throw new AppError('ValidationError', 'No such person', { person: 'Choose a person' })
    const held = await sql<{ row_id: string; in_force: boolean }[]>`
      select s.row_id, exists (select 1 from share_in_force f where f.row_id = s.row_id and f.read) as in_force from share s
      where s.share_table = ${table} and s.share_name = ${asked.row_id} and s.person = ${asked.person} and not s.set_by_app`
    if (held.some((row) => row.in_force))
      throw new AppError('ValidationError', 'This record is already shared with them. Change that share instead.', { person: 'Already has it' })
    // One that ended makes way for the new one.
    for (const row of held) await sql`delete from share where row_id = ${row.row_id}`
    if (await hasAlready(asked.person, meta, asked.row_id, asked.may))
      throw new AppError('ValidationError', `They can already ${asked.may === 'edit' ? 'edit' : 'open'} this record`, { person: 'Already has it' })
    const [saved] = await sql`
      insert into share (row_id, share_table, share_name, person, read, write, ends_on, set_by_app, created_by, updated_by)
      values (${randomBytes(5).toString('hex')}, ${table}, ${asked.row_id}, ${asked.person}, true, ${asked.may === 'edit'}, ${asked.ends_on}, false, ${user}, ${user})
      returning row_id`
    // A Table may keep its rows to some people whatever is shared: say so rather than pretend.
    if (!(await readsRow(asked.person, table, asked.row_id)))
      throw new AppError('ValidationError', 'They still could not open this record: its Table keeps its records to certain people.', { person: 'Can’t be given it' })
    await record(user, table, asked.row_id, { action: 'shared', person: asked.person, may: asked.may, ends_on: asked.ends_on })
    await notify(user, meta, asked.row_id, asked.person)
    return { id: String(saved!.row_id) }
  }))
}

/** A share `user` may change or take back, locked, with what they may give now. */
async function changeable(user: string, id: string): Promise<{ row: ShareRow & { share_table: string; share_name: string }; give: Give }> {
  const missing = () => new AppError('NotFoundError', 'That share is no longer there')
  const [at] = await sql`select share_table, share_name from share where row_id = ${id}`
  if (!at) throw missing()
  await lockShares(String(at.share_table), String(at.share_name))
  const [row] = await sql<(ShareRow & { share_table: string; share_name: string })[]>`
    select row_id, share_table, share_name, person, write, ends_on::text as ends_on, created_by, created_at, set_by_app
    from share where row_id = ${id} and person is not null for update`
  // Its app named this person, and takes the name away itself.
  if (!row || row.set_by_app) throw missing()
  const give = await mayGive(user, await getMeta(row.share_table), row.share_name)
  if (give.edits || row.created_by === user) return { row, give }
  // The same words as for a share that isn't there, unless they may see who has the record.
  if (!give.may) throw missing()
  throw new AppError('PermissionError', 'Someone else shared this record. You can take back only a share you gave.')
}

/** Change what a share allows or its last day. */
export async function changeShare(user: string, id: string, body: unknown): Promise<void> {
  assertOneself()
  const asked = parse(changeSchema, body, '{ may?: "view" | "edit", ends_on?: "YYYY-MM-DD" | null }')
  await appOperation(() => actionTransaction(async () => {
    const { row, give } = await changeable(user, id)
    const next = { may: asked.may ?? level(row), ends_on: asked.ends_on === undefined ? row.ends_on : asked.ends_on }
    if (next.may === level(row) && next.ends_on === row.ends_on) return
    // Whatever results is given anew, so it may be no more than they could give today.
    assertMayGive(give, next.may)
    await assertDay(next.ends_on)
    await sql`update share set write = ${next.may === 'edit'}, ends_on = ${next.ends_on}, updated_by = ${user}, updated_at = now() where row_id = ${id}`
    await record(user, row.share_table, row.share_name, { action: 'changed', person: row.person, ...next })
  }))
}

/** Take a share back: the record closes to that person at once. */
export async function takeBackShare(user: string, id: string): Promise<void> {
  assertOneself()
  await appOperation(() => actionTransaction(async () => {
    const { row } = await changeable(user, id)
    await sql`delete from share where row_id = ${id}`
    await record(user, row.share_table, row.share_name, { action: 'stopped', person: row.person, may: level(row), ends_on: row.ends_on })
  }))
}

/** The record's own history says who shared it with whom, whether or not its Table tracks changes, as retiring does. */
async function record(user: string, table: string, rowId: string, sharing: SharingEntry): Promise<void> {
  // The database's clock as it stands, as for all history (#432): now() is when the transaction began, which may be
  // before what came ahead of this.
  const [{ at }] = await sql<{ at: Date }[]>`select clock_timestamp() as at`
  await sql`insert into version ${sql({
    row_id: randomBytes(5).toString('hex'), created_by: user, updated_by: user, created_at: at, updated_at: at, submission_status: 'draft', position: 0,
    ref_table: table, ref_name: rowId, data: { changed: [], sharing } as unknown as string,
  })}`
  await logActivity(user, `share_${sharing.action} ${table} ${rowId}: ${sharing.person} ${sharing.may}`.slice(0, 140))
}

async function notify(user: string, meta: TableMeta, rowId: string, person: string): Promise<void> {
  // The recipient reads every column, so the record's title is theirs to see. A Table without one is named by its label.
  const row = await rawRow(meta, rowId)
  const what = meta.title_column && row ? `“${rowDisplayTitle(meta, row, rowId)}”` : `a record (${meta.label || meta.name})`
  const subject = `${(await actorNames([user])).get(user) ?? 'Someone'} shared ${what} with you`
  await sql`insert into notification_log ${sql({
    row_id: randomBytes(5).toString('hex'), created_by: user, updated_by: user, for_user: person, subject,
    ref_table: meta.name, ref_name: rowId, read: false,
  })}`
  await afterDocumentCommit(async () => publishUserEvent(person, 'notification', { subject }))
}
