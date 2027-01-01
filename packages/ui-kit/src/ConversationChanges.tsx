import type { ReactNode } from 'react'
import { MOTHERDUCK_ACCOUNT, type MergeEntry, type MotherDuckAccountEntry, type ReasonEntry, type SharingEntry, type TagEntry } from 'shared'
import { fmtDate, fmtInstant } from './format'
import type { ConversationChange, ConversationPeople } from './Conversation'
import { LongValue } from './LongValue'
import { RecordLink } from './RecordLink'

// The changes to a record, between its comments (Conversation.tsx, #1654): a row for each changed column (#1793). The
// server has already left out every column the viewer may not read.

export interface ActingAs { tester: string; tester_name?: string; person: string; person_name?: string }

/** One change to a record, as GET /api/activity gives it. */
export interface RecordVersion {
  created_by: string
  author_name?: string
  created_at: string
  data: {
    changed?: [string, unknown, unknown][]
    created?: boolean
    import_run?: string
    resolution?: { field: string; decision: 'keep' | 'source'; incoming: unknown }
    retirement?: { action: 'retired' | 'reactivated'; reason?: string }
    /** #1936: a comment on the record was edited, with the words it had, or deleted, without them. */
    comment?: { action: 'edited' | 'deleted'; kind: string; was_kind?: string; was?: string; now?: string }
    sharing?: SharingEntry & { person_name: string }
    tag?: TagEntry
    reason?: ReasonEntry & { ticket_opens?: boolean }
    /** Its name, or null where it can't be read: then it is not named, and there is no link to it. */
    motherduck_account?: MotherDuckAccountEntry & { account_name: string | null }
    merge?: MergeEntry
    agent?: { token_id: string; token_label: string }
    acting?: ActingAs
    undo?: { session: string; by: string; restored: boolean }
  } | null
}

/** How a Table's columns and values read: the Admin gives its own (its Settings' date and money formats). */
export interface ChangeFormat { label: (column: string) => string; type: (column: string) => string; value: (column: string, value: unknown) => string }

/** More than reads in a row (#1781). Folded to two lines, which are measured, so a value that fits has no Show more. */
const isLong = (words: string) => words.length > 200 || words.includes('\n')

const isNothing = (value: unknown) => value === null || value === undefined || value === ''

/** What a page may say better than its Table's description does; undefined where it has nothing better. */
export interface ChangeWords { label?: (column: string) => string | undefined; value?: (column: string, value: unknown) => string | undefined }

/** The format from a Table's description, for a page that gives none. */
export function plainFormat(columns: readonly { column_name: string; label?: string | null; column_type: string }[] = []): ChangeFormat {
  const column = (name: string) => columns.find((c) => c.column_name === name)
  const type = (name: string) => column(name)?.column_type ?? 'Data'
  return {
    label: (name) => column(name)?.label || name, type,
    value: (name, value) => {
      if (type(name) === 'Check') return value === true || value === '1' || value === 'true' ? '✓' : '✗'
      if (type(name) === 'Date') return fmtDate(String(value))
      if (type(name) === 'Datetime') return fmtInstant(String(value))
      return typeof value === 'object' ? JSON.stringify(value) : String(value)
    },
  }
}

function Value({ column, value, format, people }: { column: string; value: unknown; format: ChangeFormat; people: ConversationPeople }) {
  if (isNothing(value)) return <>—</>
  const person = typeof value === 'string' ? people[value] : undefined
  if (person?.name) return person.can_open ? <RecordLink table="Person" rowId={String(value)} name={person.name} /> : <>{person.name}</>
  const wraps = format.type(column) === 'JSON' ? 'break-all' : 'whitespace-pre-wrap wrap-anywhere'
  const words = format.value(column, value)
  return isLong(words) ? <LongValue className={wraps}>{words}</LongValue> : <span className={wraps}>{words}</span>
}

/** Each changed column in a row of its own, lined up with the others: its name, the old value, the new. A long one has the
 *  old and the new under each other, each folding on its own (#1781). */
function Rows({ changed, format, people }: { changed: [string, unknown, unknown][]; format: ChangeFormat; people: ConversationPeople }) {
  const value = (column: string, v: unknown) => <Value column={column} value={v} format={format} people={people} />
  return (
    <dl data-testid="activity-diff" className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-x-3 gap-y-0.5">
      {changed.map(([column, from, to]) => [from, to].some((v) => !isNothing(v) && isLong(format.value(column, v)))
        ? (
          <div key={column} className="col-span-2 py-1">
            <dt className="text-ink-subtle">{format.label(column)}</dt>
            <dd>
              <dl className="mt-0.5 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-2 gap-y-1">
                <dt className="text-ink-subtle">From</dt><dd>{value(column, from)}</dd>
                <dt className="text-ink-subtle">To</dt><dd className="text-ink">{value(column, to)}</dd>
              </dl>
            </dd>
          </div>
        ) : (
          <div key={column} className="contents">
            <dt className="wrap-anywhere text-ink-subtle">{format.label(column)}</dt>
            <dd className="wrap-anywhere">{value(column, from)} → <span className="font-medium text-ink">{value(column, to)}</span></dd>
          </div>
        ))}
    </dl>
  )
}

/** #1661: "shared this with Suresh, to view, until 31-Dec-2026". */
function SharingWords({ sharing, people }: { sharing: SharingEntry & { person_name: string }; people: ConversationPeople }) {
  const person = <RecordLink table="Person" rowId={sharing.person} name={sharing.person_name} canOpen={people[sharing.person]?.can_open ?? false} />
  if (sharing.action === 'stopped') return <>took this back from {person}</>
  const what = `${sharing.may === 'edit' ? 'to edit' : 'to view'}${sharing.ends_on ? `, until ${fmtDate(sharing.ends_on)}` : ''}`
  return sharing.action === 'shared' ? <>shared this with {person}, {what}</> : <>changed the share with {person}: {what}</>
}

/** #1922: "gave the reason for Linked: Works on the store reports · asked by Suresh · ticket FT-00012". */
function ReasonWords({ reason, people }: { reason: ReasonEntry & { ticket_opens?: boolean }; people: ConversationPeople }) {
  const asker = reason.asked_by ? people[reason.asked_by] : undefined
  const ticket = reason.ticket
  return (
    <>
      gave the reason for {reason.about}{reason.why && <>: <span className="whitespace-pre-wrap wrap-anywhere text-ink">{reason.why}</span></>}
      {reason.asked_by && <> · asked by <RecordLink table="Person" rowId={reason.asked_by} name={asker?.name ?? 'Unknown person'} canOpen={asker?.can_open ?? false} /></>}
      {ticket && <> · ticket {/^https?:\/\//.test(ticket) ? <a href={ticket} target="_blank" rel="noreferrer" className="text-action wrap-anywhere hover:underline">{ticket}</a>
        : <RecordLink table="tickets.ticket" rowId={ticket} name={ticket} canOpen={reason.ticket_opens ?? false} />}</>}
    </>
  )
}

/** What was done beside the record's own values, after the name of who did it; null for any other change. The Admin's
 *  ActivityTimeline says it in these words too. */
export function besideWords(data: RecordVersion['data'], people: ConversationPeople): ReactNode {
  if (data?.sharing) return <SharingWords sharing={data.sharing} people={people} />
  if (data?.tag) return <>{data.tag.action} the tag <span className="font-medium wrap-anywhere text-ink">{data.tag.tag}</span></>
  if (data?.reason) return <ReasonWords reason={data.reason} people={people} />
  // #1942: said only to whoever may open the account.
  if (data?.motherduck_account) {
    const { action, account, account_name } = data.motherduck_account
    if (!account_name) return <>{action} a MotherDuck account</>
    return <>{action} MotherDuck account <RecordLink table={MOTHERDUCK_ACCOUNT} rowId={account} name={account_name} /></>
  }
  // #1952: the other record of the merge, by name, and a link for whoever may open it.
  if (data?.merge) {
    const { action, other } = data.merge
    const person = <RecordLink table="Person" rowId={other} name={people[other]?.name ?? 'another record'} canOpen={people[other]?.can_open ?? false} />
    return action === 'merged_into' ? <>merged this record into {person}</> : action === 'took_in' ? <>merged {person} into this record</> : <>undid the merge with {person}</>
  }
  return null
}

/** "edited a decision", "changed a note into a question", "deleted a comment". */
function commentWords({ action, kind, was_kind }: NonNullable<NonNullable<RecordVersion['data']>['comment']>): string {
  const a = (of: string) => `a ${of.toLowerCase()}`
  if (action === 'deleted') return `deleted ${a(kind)}`
  // What it became says more than that it was edited; the words it had are under the line either way.
  return was_kind ? `changed ${a(was_kind)} into ${a(kind)}` : `edited ${a(kind)}`
}

/** What was done, where the rows don't say it all, and what goes under it. */
function changeWords(version: RecordVersion, format: ChangeFormat, people: ConversationPeople): Pick<ConversationChange, 'did' | 'details'> {
  const { changed = [], created, import_run, resolution, retirement, undo, agent, comment } = version.data ?? {}
  const beside = besideWords(version.data, people)
  const did = undo ? 'undid what was changed while acting'
    : retirement ? `${retirement.action} this`
    : comment ? commentWords(comment)
    : beside ? beside
    : resolution ? (resolution.decision === 'keep' ? 'kept their correction' : 'adopted the import value')
    : import_run ? 'imported this' : created ? 'created this'
    : agent || !changed.length ? 'edited' : undefined
  if (comment?.was !== undefined) return { did, details: <p className="whitespace-pre-wrap wrap-anywhere" data-testid="activity-comment-was">It said: “{comment.was}”</p> }
  if (!import_run && !resolution && !retirement?.reason && !changed.length) return { did }
  return {
    did,
    details: (
      <>
        {import_run && <p className="break-all">Import: {import_run}</p>}
        {resolution && <p className="wrap-anywhere">{format.label(resolution.field)}: {resolution.decision === 'keep'
          ? <>kept the current value instead of <Value column={resolution.field} value={resolution.incoming} format={format} people={people} /></>
          : 'accepted the source; future imports can update this field'}</p>}
        {retirement?.reason && <p data-testid="activity-retired-reason" className="whitespace-pre-wrap wrap-anywhere">Reason: {retirement.reason}</p>}
        {changed.length > 0 && <Rows changed={changed} format={format} people={people} />}
      </>
    ),
  }
}

/** A row an agent created leaves an entry with no changes, only to say so; it reads in the "created this" line. */
const isBareCreation = (version: RecordVersion) => Boolean(version.data?.created && !version.data.changed?.length)

export function changesOf(versions: readonly RecordVersion[], created: { created_by?: string | null; author_name?: string; created_at?: string | null } | undefined, format: ChangeFormat, people: ConversationPeople): ConversationChange[] {
  const line = (key: string, by: { created_by: string; author_name?: string; created_at: string }, data: RecordVersion['data'] | undefined, words: Pick<ConversationChange, 'did' | 'details'>): ConversationChange => ({
    key, by: { row_id: by.created_by, name: by.author_name ?? 'Unknown person' }, at: by.created_at, ...words,
    ...(data?.acting ? { acting: data.acting } : {}), ...(data?.agent ? { agent: data.agent.token_label } : {}),
  })
  const birth = versions.find(isBareCreation)
  return [
    ...(created?.created_at && created.created_by ? [line('created', { created_by: created.created_by, author_name: created.author_name, created_at: created.created_at }, birth?.data, { did: 'created this' })] : []),
    ...versions.filter((version) => !isBareCreation(version)).map((version, i) => line(String(i), version, version.data, changeWords(version, format, people))),
  ]
}
