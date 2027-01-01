import { linkTargetNames } from './views'
import { withInstalledAppVersions } from './app-lifecycle'
import { sql } from './db'
import { getDoc } from './document'
import { getMeta } from './meta'
import { tableRelation } from './table-engine'
import { AppError } from './errors'
import { PLATFORM_SCHEMA } from './platform-schema'
import { anyTableLinkCount } from './any-table-link'
import { actorNames, namesFor } from './actor-names'
import { openablePeople } from './people-directory'
import { personLabels } from './person-labels'
import { COMMENT_COLUMNS, followOf, peopleIn, shapeComments } from './conversation'
import { countingShares } from './permissions'
import { isBeside } from './record-history'
import { recordFiles } from './record-files'
import { readsRow } from './runtime-mail'
import type { ActingMark } from './view-as-context'
import { rowTitles } from './row-titles'
import { MOTHERDUCK_ACCOUNT, type MergeEntry, type MotherDuckAccountEntry, type ReasonEntry, type SharingEntry, type TagEntry } from 'shared'

// Platform records that name one row by its id in plain text, beside a column
// naming its Table: its timeline, attachments, shares, assignments, tags,
// notifications, emails, access entries and row-level data scopes. No
// foreign key ties them to the row, so renaming carries them along here.
// test/document-activity.test.ts holds this list equal to the person
// registry's conditional ids, so a new such column cannot be missed.
export const ROW_ID_HOLDERS = [
  { relation: 'access_log', tableColumn: 'ref_table', nameColumn: 'reference_name' },
  // #1469: what a session changed while acting follows the row it names.
  { relation: 'act_as_change', tableColumn: 'ref_table', nameColumn: 'ref_name' },
  { relation: 'change_proposal', tableColumn: 'target_table', nameColumn: 'target_row' },
  { relation: 'change_proposal', tableColumn: 'target_table', nameColumn: 'result_row' },
  { relation: 'comment', tableColumn: 'ref_table', nameColumn: 'ref_name' },
  { relation: 'conversation_follow', tableColumn: 'ref_table', nameColumn: 'ref_name' },
  { relation: 'data_scope', tableColumn: 'allow_table', nameColumn: 'for_value' },
  { relation: 'email_queue', tableColumn: 'ref_table', nameColumn: 'reference_name' },
  { relation: 'file', tableColumn: 'ref_table', nameColumn: 'ref_name' },
  { relation: 'import_source', tableColumn: 'ref_table', nameColumn: 'ref_name' },
  { relation: 'import_conflict', tableColumn: 'ref_table', nameColumn: 'ref_name' },
  { relation: 'notification_log', tableColumn: 'ref_table', nameColumn: 'ref_name' },
  { relation: 'request_log', tableColumn: 'ref_table', nameColumn: 'ref_row' },
  { relation: 'share', tableColumn: 'share_table', nameColumn: 'share_name' },
  // #1650: people's stars.
  { relation: 'starred_record', tableColumn: 'ref_table', nameColumn: 'ref_name' },
  { relation: 'tag_link', tableColumn: 'ref_table', nameColumn: 'ref_name' },
  { relation: 'todo', tableColumn: 'ref_table', nameColumn: 'reference_name' },
  { relation: 'version', tableColumn: 'ref_table', nameColumn: 'ref_name' },
  { relation: 'workflow_action', tableColumn: 'ref_table', nameColumn: 'ref_name' },
] as const

/** Repoint every platform record naming `table` row `oldId` to `newId`.
 *  The caller holds the renamed row's lock inside its transaction. */
export async function repointRowActivity(tx: typeof sql, table: string, oldId: string, newId: string) {
  // A tag the target id already carries (left by an earlier row of that id)
  // would collide on tag_link's key; the row keeps one copy of it.
  await tx`
    delete from ${tx(`${PLATFORM_SCHEMA}.tag_link`)} old
    where old.ref_table = ${table} and old.ref_name = ${oldId}
      and exists (select 1 from ${tx(`${PLATFORM_SCHEMA}.tag_link`)} t
                  where t.ref_table = ${table} and t.ref_name = ${newId} and t.tag_id = old.tag_id)`
  // #1654: likewise someone's choice to follow the target id's conversation; the renamed row's own choice stands.
  await tx`
    delete from ${tx(`${PLATFORM_SCHEMA}.conversation_follow`)} t
    where t.ref_table = ${table} and t.ref_name = ${newId}
      and exists (select 1 from ${tx(`${PLATFORM_SCHEMA}.conversation_follow`)} old
                  where old.ref_table = ${table} and old.ref_name = ${oldId} and old.person = t.person)`
  // #1650: likewise a person's star left on the target id.
  await tx`
    delete from ${tx(`${PLATFORM_SCHEMA}.starred_record`)} old
    where old.ref_table = ${table} and old.ref_name = ${oldId}
      and exists (select 1 from ${tx(`${PLATFORM_SCHEMA}.starred_record`)} s
                  where s.ref_table = ${table} and s.ref_name = ${newId} and s.person = old.person)`
  for (const { relation, tableColumn, nameColumn } of ROW_ID_HOLDERS)
    await tx`
      update ${tx(`${PLATFORM_SCHEMA}.${relation}`)} set ${tx(nameColumn)} = ${newId}
      where ${tx(tableColumn)} = ${table} and ${tx(nameColumn)} = ${oldId}`
  // #1942: what people's histories say of an account names it by its id.
  if (table === MOTHERDUCK_ACCOUNT)
    await tx`update version set data = jsonb_set(data, '{motherduck_account,account}', to_jsonb(${newId}::text))
      where ref_table = 'Person' and data->'motherduck_account'->>'account' = ${oldId}`
}

// Internal callers must authorize and lock the source row first. Counts may
// include hidden activity, but never expose its values or another row's ID.
// A row with any of these is refused deletion, so no one's work is lost
// (#321; app rows have always been). #1661: that it was once shared is no one's work, and anyone who opens a row
// may share it, so neither that history nor a share that has ended holds it back; a share in force does.
// #1936: nor does the history of a comment's own edits: its writer takes back all of it, or an edited one could never go.
export async function retainedActivityCounts(tx: typeof sql, table: string, rowId: string) {
  const [counts] = await tx`
    select (select count(*)::int from comment where ref_table = ${table} and ref_name = ${rowId}) as comments,
           (select count(*)::int from version where ref_table = ${table} and ref_name = ${rowId}
              and data->>'created' is distinct from 'true' and not ${isBeside()} and ref_table <> 'Comment') as versions,
           (select count(*)::int from file where ref_table = ${table} and ref_name = ${rowId}) as files,
           (select count(*)::int from share_in_force where share_table = ${table} and share_name = ${rowId}) as shares`
  return { comments: Number(counts.comments), versions: Number(counts.versions),
    files: Number(counts.files), shares: Number(counts.shares) }
}

const KINDS: Record<string, [string, string]> = {
  comments: ['comment', 'comments'], versions: ['history entry', 'history entries'],
  files: ['attachment', 'attachments'], shares: ['share', 'shares'],
  references: ['row linking to it', 'rows linking to it'],
}

// #859: what a refused delete offers, on a Table whose rows can be retired.
export const RETIRE_INSTEAD = 'Retire it instead to take it out of use and keep its history.'
// #1060: a grant is never retired, since retiring never changes who may see
// what. It ends under Who Can Use It on the Table's Settings, which keeps its history (#1034).
export const UNTICK_INSTEAD = "To end the grant, untick it under Who Can Use It in the Table's Settings: its history stays."

/** What a refused delete of a row of `table` offers instead, if anything. */
export type DeleteInstead = { advice: string; fields: Record<string, string> } | null
export function deleteInstead(table: string, retirable: boolean): DeleteInstead {
  if (table === 'Permission') return { advice: UNTICK_INSTEAD, fields: {} }
  return retirable ? { advice: RETIRE_INSTEAD, fields: { retire: 'available' } } : null
}

/** Refuse a delete while the row has retained activity, naming each kind and
 *  its count, e.g. "it has 2 comments and 1 history entry". `label` names
 *  the row as the caller reads it, looked up only on a refusal (#959). */
export async function assertNothingRetained(counts: Record<string, number>, instead: DeleteInstead, label: () => Promise<string>): Promise<void> {
  const held = Object.entries(counts).filter(([, n]) => n > 0)
    .map(([kind, n]) => `${n} ${KINDS[kind]?.[n === 1 ? 0 : 1] ?? kind}`)
  if (!held.length) return
  const list = held.length === 1 ? held[0] : `${held.slice(0, -1).join(', ')} and ${held.at(-1)}`
  throw new AppError('ValidationError', `${await label()} cannot be deleted: it has ${list}${instead ? `. ${instead.advice}` : ''}`,
    { ...Object.fromEntries(Object.entries(counts).map(([key, count]) => [key, String(count)])), ...instead?.fields })
}

export async function retainedDocumentCounts(tx: typeof sql, table: string, rowId: string) {
  const activity = await retainedActivityCounts(tx, table, rowId)
  let references = 0
  // #1021: a link to a view of it counts too.
  const columns = await tx`select parent, column_name from column_def where column_type = 'Reference' and reference_table in ${tx(await linkTargetNames(table, tx))}`
  for (const column of columns) {
    const meta = await getMeta(String(column.parent))
    if (meta.data_source || meta.kind === 'settings') throw new AppError('ValidationError', 'Deletion cannot prove references from nonlocal Tables')
    const [count] = await tx`select count(*)::int as n from ${tx(await tableRelation(meta.name))} where ${tx(String(column.column_name))} = ${rowId}`
    references += Number(count.n)
  }
  // #881: links to it from a link to a row of any Table count the same.
  references += await anyTableLinkCount(tx, table, rowId)
  return { comments: activity.comments, versions: activity.versions, references,
    files: activity.files, shares: activity.shares }
}

/** Which of these are tickets the viewer may open; none where Tickets isn't installed. */
async function openTickets(named: string[], user: string): Promise<Set<string>> {
  if (!named.length || !(await sql`select to_regclass('tickets.ticket') is not null as present`)[0]!.present) return new Set()
  const unique = [...new Set(named)]
  // The page asking is not Tickets' own, so no version of that app is asked of it.
  const open = await withInstalledAppVersions(() => Promise.all(unique.map((id) => readsRow(user, 'tickets.ticket', id))))
  return new Set(unique.filter((_, i) => open[i]))
}

export async function documentActivity(table: string, name: string, user: string) {
  const visibleDoc = await getDoc(table, name, user)
  // #1654: a hidden column is the Table's own bookkeeping: that the record was edited is said, not its values.
  const meta = await getMeta(table)
  // #1021: a view's row is its base's row, and so are its comments and history; getDoc above has asked the view's filter.
  const stored = meta.view_of ?? table
  const bookkeeping = new Set(meta.columns.filter((column) => column.hidden).map((column) => column.column_name))
  const visibleFields = new Set(Object.keys(visibleDoc).filter((field) => !bookkeeping.has(field)))
  const [comments, everyVersion] = await Promise.all([
    sql`select ${COMMENT_COLUMNS()} from comment
        where comment.ref_table = ${stored} and comment.ref_name = ${name} order by comment.created_at asc`,
    sql`select data, created_by, created_at from version
        where ref_table = ${stored} and ref_name = ${name} order by created_at asc`,
  ])
  // #1661: someone who opens the row only because a person shared it with them isn't told who else has it.
  const isSharing = (version: Record<string, unknown>) => Boolean((version.data as { sharing?: unknown } | null)?.sharing)
  const hidesSharing = everyVersion.some(isSharing) && !(await countingShares('app', () => readsRow(user, stored, name)))
  // #1942: an account linked to this person is told to whoever may open it, by its name as it is now, and to nobody else.
  const accountOf = (version: Record<string, unknown>) => (version.data as { motherduck_account?: MotherDuckAccountEntry } | null)?.motherduck_account
  const accounts = await rowTitles(user, everyVersion.flatMap((version) => accountOf(version)?.account ?? []).map((row_id) => ({ table: MOTHERDUCK_ACCOUNT, row_id })), { titleColumnOnly: true })
  const accountName = (id: string) => accounts.find((account) => account.row_id === id)?.title
  const versions = everyVersion.filter((version) => {
    const linked = accountOf(version)
    return !(hidesSharing && isSharing(version)) && !(linked && !accountName(linked.account))
  })
  // #1896: the files put on the record are part of its history. One chosen for a column is there as that column's change.
  const files = (await recordFiles(table, name, user)).filter((file) => !file.in_column)
  // Only authors of this already-authorized row's activity are resolved.
  // This does not grant the caller access to the Person directory or emails.
  // #829: the row's own creator is resolved too. A source-bound row has none.
  const ids = [...new Set([...versions, ...files, visibleDoc].map(entry => entry.created_by).filter(id => id != null).map(String))]
  // #1224: one helper names people, service accounts and system steps alike.
  const names = await actorNames(ids)
  const withAuthor = (entry: Record<string, unknown>) => ({
    ...entry,
    author_name: names.get(String(entry.created_by)) ?? 'Unknown person',
  })
  // #1469: a change made while acting names the tester and the person acted as.
  const acted = versions.flatMap((version) => (version.data as { acting?: ActingMark } | null)?.acting ?? [])
  const actedNames = await actorNames(acted.flatMap((mark) => [mark.tester, mark.person]))
  const marks = new Map(acted.map((mark) => [mark.tester + mark.person, { tester: mark.tester, person: mark.person,
    tester_name: actedNames.get(mark.tester) ?? 'Unknown person', person_name: actedNames.get(mark.person) ?? 'Unknown person' }]))
  // #1661: whom the row was shared with, by name.
  const sharedNames = await namesFor(user, [], versions.flatMap((version) => (version.data as { sharing?: SharingEntry } | null)?.sharing?.person ?? []))
  const reasons = versions.flatMap((version) => (version.data as { reason?: ReasonEntry } | null)?.reason ?? [])
  const tickets = await openTickets(reasons.flatMap((reason) => reason.ticket ?? []), user)
  const visibleVersions = versions.map((version) => {
    const data = version.data as { changed?: [string, unknown, unknown][]; created?: boolean; import_run?: string; resolution?: { field: string; decision: string; incoming: unknown }; retirement?: { action: string; reason?: string }; sharing?: SharingEntry; tag?: TagEntry; reason?: ReasonEntry; motherduck_account?: MotherDuckAccountEntry; merge?: MergeEntry; agent?: { token_id: string; token_label: string }; acting?: ActingMark; undo?: { session: string; by: string; restored: boolean } } | null
    return {
      ...withAuthor(version),
      data: {
        ...(data?.created ? { created: true } : {}),
        ...(data?.import_run ? { import_run: data.import_run } : {}),
        // #1083 (D8): made by an agent through /mcp, with this access token.
        ...(data?.agent ? { agent: data.agent } : {}),
        // #1469: made by a tester acting as the person, and what an Undo put back.
        ...(data?.acting ? { acting: marks.get(data.acting.tester + data.acting.person) } : {}),
        ...(data?.undo ? { undo: data.undo } : {}),
        // #859: who retired or reactivated the row, and why.
        ...(data?.retirement ? { retirement: data.retirement } : {}),
        // #1936: a comment on it was edited, with the words it had, or deleted. Whoever opens the row reads its comments.
        ...((data as { comment?: unknown } | null)?.comment ? { comment: (data as { comment?: unknown }).comment } : {}),
        ...(data?.sharing ? { sharing: { ...data.sharing, person_name: sharedNames.get(data.sharing.person) ?? 'Unknown person' } } : {}),
        // Whoever opens the row sees its tags, and so who added and removed them.
        ...(data?.tag ? { tag: data.tag } : {}),
        // #1922: why it was done; who asked reads by name, below, and the ticket is a link where the viewer may open it.
        ...(data?.reason ? { reason: { ...data.reason, ...(tickets.has(data.reason.ticket ?? '') ? { ticket_opens: true } : {}) } } : {}),
        ...(data?.motherduck_account ? { motherduck_account: { ...data.motherduck_account, account_name: accountName(data.motherduck_account.account)! } } : {}),
        // #1952: the other record of a merge is named below, with the people a change names.
        ...(data?.merge ? { merge: data.merge } : {}),
        ...(data?.resolution && visibleFields.has(data.resolution.field) ? { resolution: data.resolution } : {}),
        changed: (data?.changed ?? []).filter(([field]) => visibleFields.has(field)),
      },
    }
  })
  // #829: who made the row, and when, opens its Activity.
  const created = withAuthor({ created_by: visibleDoc.created_by, created_at: visibleDoc.created_at })
  const shaped = await shapeComments(comments, user)
  // Who each person here is, as this viewer may see them. A person a change names (who a ticket is with) is named to
  // everyone (#1771), and a link to whoever may open them.
  const changedPeople = visibleVersions.flatMap((version) => version.data.changed.flatMap(([, from, to]) => [from, to])).filter((v): v is string => typeof v === 'string' && /^psn_\w+$/.test(v)).concat(reasons.flatMap((reason) => reason.asked_by ?? []), visibleVersions.flatMap((version) => version.data.merge?.other ?? []))
  const shown = [...ids, ...sharedNames.keys(), ...acted.flatMap((mark) => [mark.tester, mark.person]), ...peopleIn(shaped)]
  const [labels, openable] = await Promise.all([personLabels([...shown, ...changedPeople], user), openablePeople([...shown, ...changedPeople], user)])
  const changedNames = await namesFor(user, [], changedPeople)
  const people = Object.fromEntries([
    ...shown.map((id) => [id, { can_open: false }] as const),
    ...changedPeople.map((id) => [id, { can_open: false, name: changedNames.get(id) ?? 'Unknown person' }] as const),
    ...[...labels].map(([id, label]) => [id, { can_open: openable.has(id), label, ...(changedNames.has(id) ? { name: changedNames.get(id) } : {}) }] as const),
  ])
  return {
    created, versions: visibleVersions, follow: await followOf({ table, row_id: name }, user), people,
    comments: shaped, files: files.map(withAuthor),
  }
}
