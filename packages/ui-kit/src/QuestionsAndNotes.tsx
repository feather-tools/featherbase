// #1654: what a person was asked, asked, noted and may want to know was decided, from every record they can open. The
// server decides what is here; a question opens in place, with the same card and buttons as on its record.
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { fmtCount, fmtDate, fmtDay } from './format'
import { WrittenVia } from './AgentMark'
import { Button } from './Button'
import { COMMENTS_TOPIC, useCommentActions } from './Comments'
import { ContentTabs } from './ContentTabs'
import type { ConversationComment, ConversationPeople, ConversationPerson } from './Conversation'
import { ConversationEntry, Words, questionWords, type Draft } from './ConversationEntry'
import { EmptyState } from './EmptyState'
import { SearchInput } from './Field'
import { ChevronDown, ChevronRight } from './icons'
import { Notice } from './Notice'
import { PersonLabel } from './PersonLabel'
import { usePlatformRead } from './platform'
import { RecordLink, useRecordHref } from './RecordLink'
import { Segmented } from './Segmented'
import { StatusPill } from './StatusPill'
import { TABLE_CLASSES, cellClasses, headCellClasses } from './TableLook'
import { unsentWords } from './unsent-words'

type List = 'to_me' | 'asked' | 'notes' | 'decisions'
type Item = ConversationComment & { record: { table: string; row_id: string; title: string; table_label: string }; replies: ConversationComment[] }
interface Collected { total: number; counts: Record<List, number>; people: ConversationPeople; items: Item[]; viewer?: string }

const LISTS: Record<List, { label: string; heads: string[] }> = {
  to_me: { label: 'Questions To Me', heads: ['Question', 'About', 'Asked By', 'Needed By', 'State'] },
  asked: { label: 'Questions I Asked', heads: ['Question', 'About', 'With', 'Needed By', 'State'] },
  notes: { label: 'My Notes', heads: ['Note', 'About', 'Written'] },
  decisions: { label: 'Decisions', heads: ['Decision', 'About', 'Decided By', 'On'] },
}
const PEOPLE = new Set(['Asked By', 'With', 'Decided By'])
const PAGE = 50

/** Where one list is read; the sidebar reads the first few of what waits from the same place. */
export const questionsAndNotesPath = (list: List, more: Record<string, string> = {}) => `/api/questions_and_notes?${new URLSearchParams({ list, ...more })}`
export const WAITING_QUESTIONS_PATH = '/api/questions_and_notes/waiting'

/** `question`: one a link asks for, opened among the questions to the person. */
export function QuestionsAndNotes({ question = null }: { question?: string | null }) {
  const [list, setList] = useState<List>('to_me')
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => { if (question) { setList('to_me'); setSearch(''); setOpen((was) => new Set(was).add(question)) } }, [question])
  const [reach, setReach] = useState<'followed' | 'all'>('followed')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [said, setSaid] = useState<string | null>(null)
  const q = useDeferredValue(search.trim())
  const read = usePlatformRead<Collected>(questionsAndNotesPath(list, { reach, q, limit: String(limit) }), { topics: [COMMENTS_TOPIC] })
  // The last answer stays while the next one is read, so the page does not blink.
  const [last, setLast] = useState<{ list: List; data: Collected }>()
  useEffect(() => { if (read.data) setLast({ list, data: read.data }) }, [read.data, list])
  const data = read.data ?? (last?.list === list ? last.data : undefined)
  const [drafts, setDrafts] = useState<Drafts>(new Map())
  const keepDraft = useCallback((id: string, draft: Draft | null) => setDrafts((was) => {
    const next = new Map(was)
    if (draft) next.set(id, draft)
    else next.delete(id)
    return next
  }), [])
  const counts = data?.counts ?? last?.data.counts

  const content = (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {list === 'decisions' && <Segmented label="Which decisions" value={reach} onChange={setReach}
          options={[{ value: 'followed', label: 'Records I Follow' }, { value: 'all', label: 'Every Record I Can Open' }]} />}
        <SearchInput aria-label="Search" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {said && <Notice tone="positive">{said}</Notice>}
      {data ? <Rows key={list} list={list} reach={reach} data={data} searched={!!q} drafts={drafts} keepDraft={keepDraft} question={question} open={open} setOpen={setOpen} onSaid={setSaid} />
        : read.error ? <Notice tone="negative">Your questions and notes could not be read. <Button onClick={() => void read.refresh()}>Try Again</Button></Notice>
          : <p className="text-sm text-ink-muted">Loading…</p>}
      {data && data.total > data.items.length && (
        limit < 100 ? <div><Button onClick={() => setLimit(100)}>Show More</Button></div>
          : <p className="text-sm text-ink-muted">The first {data.items.length} of {fmtCount(data.total)}. Search to find the rest.</p>
      )}
    </div>
  )
  return (
    <ContentTabs label="Questions and notes" value={list} onChange={(next) => { setList(next as List); setSearch(''); setLimit(PAGE); setSaid(null) }}
      tabs={(Object.keys(LISTS) as List[]).map((id) => ({ id, label: counts ? `${LISTS[id].label} ${fmtCount(counts[id])}` : LISTS[id].label, content: id === list ? content : null }))} />
  )
}

type Drafts = ReadonlyMap<string, Draft>

function Rows({ list, reach, data, searched, drafts, keepDraft, question, open, setOpen, onSaid }: {
  list: List; reach: 'followed' | 'all'; data: Collected; searched: boolean; drafts: Drafts; keepDraft: (id: string, draft: Draft | null) => void; question: string | null; open: ReadonlySet<string>; setOpen: Dispatch<SetStateAction<ReadonlySet<string>>>; onSaid: (said: string | null) => void
}) {
  // One being answered here stays where it was until it is sent or cancelled, though someone else closed it meanwhile.
  const shownBefore = useRef<Item[]>([])
  const items = [...data.items]
  if (!searched) shownBefore.current.forEach((item, i) => { if (drafts.has(item.row_id) && !items.some((now) => now.row_id === item.row_id)) items.splice(i, 0, item) })
  useEffect(() => { if (!searched) shownBefore.current = items })
  if (!items.length) return searched
    ? <EmptyState title="Nothing Found" body="No words here match your search." />
    : <EmptyState title="Nothing Here" body={list === 'decisions' && reach === 'followed' ? 'No decision on a record you follow. Look at every record you can open instead.' : 'What you ask, note or are asked appears here, from every record.'} />
  const { heads, label } = LISTS[list]
  const asks = list === 'to_me' || list === 'asked'
  const toggle = (id: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next })
  const cell = (index: number) => cellClasses({ first: index === 0, last: index === heads.length - 1 })
  return (
    <div className="overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
      <table className={TABLE_CLASSES}>
        <thead><tr>{heads.map((head, i) => <th key={head} scope="col" className={headCellClasses({ first: i === 0, last: i === heads.length - 1 })}>{head}</th>)}</tr></thead>
        {items.map((item) => {
          const shown = asks && open.has(item.row_id)
          const Fold = shown ? ChevronDown : ChevronRight
          const cells: ReactNode[] = [
            <About key="about" record={item.record} />,
            ...(asks ? [
              <Person key="who" person={list === 'to_me' ? { row_id: item.created_by, name: item.author_name } : item.question!.with} people={data.people} via={list === 'to_me' ? item : undefined} />,
              item.question!.needed_by ? fmtDate(item.question!.needed_by) : '—', <QuestionState key="state" question={item.question!} />,
            ] : list === 'notes' ? [fmtDay(new Date(item.created_at))]
              : [<Person key="who" person={{ row_id: item.created_by, name: item.author_name }} people={data.people} via={item} />, fmtDay(new Date(item.created_at))]),
          ]
          return (
            <tbody key={item.row_id} data-testid="collected-item">
              <tr className="group">
                <th scope="row" className={`${cell(0)} w-2/5 min-w-48 font-normal`}>
                  <div className="flex items-start gap-2">
                    {asks && <button type="button" aria-expanded={shown} aria-label={shown ? 'Close this question' : 'Open this question'} onClick={() => toggle(item.row_id)}
                      className="grid size-6 shrink-0 place-items-center rounded-control text-ink-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"><Fold aria-hidden size={16} /></button>}
                    {/* The reader wrote these, so no column names a writer for the mark to follow. */}
                    {list === 'asked' || list === 'notes' ? <div><Words comment={item} /><WrittenVia comment={item} alone /></div> : <Words comment={item} />}
                  </div>
                </th>
                {/* a record's and a person's name wrap at any letter, so they are given room of their own */}
                {cells.map((value, i) => <td key={i} className={`${cell(i + 1)} ${i === 0 || PEOPLE.has(heads[i + 1]!) ? 'min-w-32' : 'whitespace-nowrap'}`}>{value}</td>)}
              </tr>
              {shown && <tr><td colSpan={heads.length} className="pt-1 pb-3"><Opened item={item} asked={item.row_id === question} people={data.people} viewer={data.viewer} draft={drafts.get(item.row_id)} keepDraft={keepDraft} onSaid={onSaid} /></td></tr>}
            </tbody>
          )
        })}
      </table>
    </div>
  )
}

function QuestionState({ question }: { question: NonNullable<Item['question']> }) {
  if (question.state === 'Closed') return <StatusPill tone={question.no_longer_needed ? 'missing' : 'positive'}>{questionWords(question)}</StatusPill>
  if (question.state === 'Answered') return <StatusPill tone="caution">{questionWords(question)}</StatusPill>
  return question.overdue ? <StatusPill tone="negative">Overdue</StatusPill> : <StatusPill tone="caution">Waiting for an answer</StatusPill>
}

function About({ record }: { record: Item['record'] }) {
  return <><RecordLink table={record.table} rowId={record.row_id} name={record.title} /><span className="block text-xs text-ink-muted">{record.table_label}</span></>
}

/** `via`: what they wrote, where the mark of an agent that wrote it follows their name. */
function Person({ person, people, via }: { person: ConversationPerson; people: ConversationPeople; via?: Item }) {
  const known = people[person.row_id]
  return <><PersonLabel rowId={person.row_id} name={person.name} label={known?.label} canOpen={known?.can_open ?? true} className="[container-type:normal]" />{via && <WrittenVia comment={via} />}</>
}

/** `asked`: a link named this one, so it is brought into view. */
function Opened({ item, asked, people, viewer, draft, keepDraft, onSaid }: { item: Item; asked: boolean; people: ConversationPeople; viewer?: string; draft?: Draft; keepDraft: (id: string, draft: Draft | null) => void; onSaid: (said: string | null) => void }) {
  const actions = useCommentActions()(item.record)
  const { table, row_id } = item.record
  const unsent = useMemo(() => unsentWords(viewer, table, row_id), [viewer, table, row_id])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (asked) box.current?.scrollIntoView?.({ block: 'nearest' }) }, [asked])
  return <div ref={box}><ConversationEntry comment={item} replies={item.replies} people={people} actions={actions} page={useRecordHref(item.record.table, item.record.row_id)}
    draft={draft} onDraft={(next) => keepDraft(item.row_id, next)} unsent={unsent} onSaid={onSaid} /></div>
}
