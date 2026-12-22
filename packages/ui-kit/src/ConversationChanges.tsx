import type { ReactNode } from 'react'
import type { SharingEntry } from 'shared'
import { fmtDate, fmtInstant } from './format'
import type { ConversationChange, ConversationPeople } from './Conversation'
import { RecordLink } from './RecordLink'

// The changes to a record, in words, between its comments (Conversation.tsx, #1654). The server has already left out
// every column the viewer may not read.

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
    sharing?: SharingEntry & { person_name: string }
    agent?: { token_id: string; token_label: string }
    acting?: ActingAs
    undo?: { session: string; by: string; restored: boolean }
  } | null
}

/** How a Table's columns and values read: the Admin gives its own (its Settings' date and money formats). */
export interface ChangeFormat { label: (column: string) => string; type: (column: string) => string; value: (column: string, value: unknown) => string }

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

function Value({ column, value, format, people, none = '∅' }: { column: string; value: unknown; format: ChangeFormat; people: ConversationPeople; none?: string }) {
  if (isNothing(value)) return <>{none}</>
  const person = typeof value === 'string' ? people[value] : undefined
  if (person?.name) return person.can_open ? <RecordLink table="Person" rowId={String(value)} name={person.name} /> : <>{person.name}</>
  return <span className={format.type(column) === 'JSON' ? 'break-all' : 'whitespace-pre-wrap wrap-anywhere'}>{format.value(column, value)}</span>
}

/** #1661: "shared this with Suresh, to view, until 31-Dec-2026". */
function SharingWords({ sharing, people }: { sharing: SharingEntry & { person_name: string }; people: ConversationPeople }) {
  const person = <RecordLink table="Person" rowId={sharing.person} name={sharing.person_name} canOpen={people[sharing.person]?.can_open ?? false} />
  if (sharing.action === 'stopped') return <>took this back from {person}</>
  const what = `${sharing.may === 'edit' ? 'to edit' : 'to view'}${sharing.ends_on ? `, until ${fmtDate(sharing.ends_on)}` : ''}`
  return sharing.action === 'shared' ? <>shared this with {person}, {what}</> : <>changed the share with {person}: {what}</>
}

function changeWords(version: RecordVersion, format: ChangeFormat, people: ConversationPeople): { words: ReactNode; details?: ReactNode } {
  const { changed = [], created, import_run, resolution, retirement, sharing, undo } = version.data ?? {}
  const value = (column: string, v: unknown, none?: string) => <Value column={column} value={v} format={format} people={people} none={none} />
  const what = undo ? 'undid what was changed while acting'
    : retirement ? `${retirement.action} this`
    : sharing ? <SharingWords sharing={sharing} people={people} />
    : resolution ? (resolution.decision === 'keep' ? 'kept their correction' : 'adopted the import value')
    : import_run ? 'imported this' : created ? 'created this' : null
  const list = [
    ...(import_run ? [<>Import: {import_run}</>] : []),
    ...(resolution ? [<>{format.label(resolution.field)}: {resolution.decision === 'keep'
      ? <>kept the current value instead of <Value column={resolution.field} value={resolution.incoming} format={format} people={people} /></>
      : 'accepted the source; future imports can update this field'}</>] : []),
    ...(retirement?.reason ? [<span data-testid="activity-retired-reason" className="whitespace-pre-wrap wrap-anywhere">Reason: {retirement.reason}</span>] : []),
  ]
  // One change made by hand reads as a sentence; several, or an agent's, are listed under the line.
  if (!what && !version.data?.agent && changed.length === 1) {
    const [column, from, to] = changed[0]!
    return { words: <span data-testid="activity-diff">changed {format.label(column)} from {value(column, from, 'nothing')} to {value(column, to, 'nothing')}</span> }
  }
  const lines = [...list, ...changed.map(([column, from, to]) => <>{format.label(column)}: {value(column, from)} → {value(column, to)}</>)]
  return {
    words: what ?? 'edited',
    details: lines.length ? <ul data-testid="activity-diff" className="mt-0.5 list-disc pl-5">{lines.map((line, i) => <li key={i} className="wrap-anywhere">{line}</li>)}</ul> : undefined,
  }
}

/** A row an agent created leaves an entry with no changes, only to say so; it reads in the "created this" line. */
const isBareCreation = (version: RecordVersion) => Boolean(version.data?.created && !version.data.changed?.length)

export function changesOf(versions: readonly RecordVersion[], created: { created_by?: string | null; author_name?: string; created_at?: string | null } | undefined, format: ChangeFormat, people: ConversationPeople): ConversationChange[] {
  const line = (key: string, by: { created_by: string; author_name?: string; created_at: string }, data: RecordVersion['data'] | undefined, words: ReactNode, details?: ReactNode): ConversationChange => ({
    key, by: { row_id: by.created_by, name: by.author_name ?? 'Unknown person' }, at: by.created_at, content: words, details,
    ...(data?.acting ? { acting: data.acting } : {}), ...(data?.agent ? { agent: data.agent.token_label } : {}),
  })
  const birth = versions.find(isBareCreation)
  return [
    ...(created?.created_at && created.created_by ? [line('created', { created_by: created.created_by, author_name: created.author_name, created_at: created.created_at }, birth?.data, 'created this')] : []),
    ...versions.filter((version) => !isBareCreation(version)).map((version, i) => {
      const { words, details } = changeWords(version, format, people)
      return line(String(i), version, version.data, words, details)
    }),
  ]
}
