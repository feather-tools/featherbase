import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { PersonLabel } from 'shared'
import { AgentMark } from './AgentMark'
import { DropHere, FileChips, filesAsChanges, useAttaching, type RecordFiles } from './AttachFiles'
import { Button } from './Button'
import { Composer } from './Composer'
import { ActingMark, ConversationEntry, PersonLink, When, besideTimeClasses, commentAnchor, type TimeSide } from './ConversationEntry'
import { MenuButton, useCall, type FoundMention, type FoundPerson } from './ConversationParts'
import { ConversationView, DAYS, EVERYONE, ORDERS, SIDES, type Shown } from './ConversationView'
import { fmtDayHeading, timelineDayKey } from './format'
import { ChevronDown, ChevronRight } from './icons'
import { Writes } from './LookOnly'
import { Notice } from './Notice'
import { useSavedChoice } from './saved-choice'
import type { UnsentWords } from './unsent-words'

// #1654: the comments and history of one record, the same panel on every page: what was asked, noted, decided and
// changed, in the order it happened, and the box to write the next. The agreed design: docs/design/mockups/comments/.
//
// It draws and asks; it fetches nothing but how the person likes to read a history (#1793). The page gives what the server answered and what to call. A call's promise
// settles once the page has the new state (it refreshes `comments`, `follow` itself); one that rejects with an Error
// has its words shown where the person pressed, and nothing they typed is lost.

export interface ConversationPerson { row_id: string; name: string }
export type CommentKind = 'Comment' | 'Question' | 'Note' | 'Decision'
export type FollowMode = 'Following' | 'Only When Named' | 'Muted'

export interface ConversationComment {
  row_id: string
  content: string
  created_by: string
  author_name: string
  created_at: string
  updated_at: string
  /** Whom an @ in the words names, as written there. `can_open`: whether this reader may open them; missing means yes. */
  mentions?: (ConversationPerson & { text: string; can_open?: boolean })[]
  /** #1469: written by a tester acting as the author. */
  acting?: { tester: string; tester_name?: string; person: string; person_name?: string }
  /** #1955: the agent that wrote it, by its access token's name then. */
  agent?: { token_label: string }
  /** Changed since by the other hand: an agent, or a person where an agent wrote it. */
  edited?: { agent: { token_label: string } } | { by_hand: true }
  /** When its words, or what it is, were last changed (#1936): said beside it. The words it had are in the record's history. */
  edited_at?: string
  kind: CommentKind
  /** The comment whose thread this is in; threads are one level deep. */
  reply_to: string | null
  reply_as: 'Answer' | 'Ask Again' | null
  question: null | {
    state: 'Open' | 'Answered' | 'Closed'
    with: ConversationPerson
    /** YYYY-MM-DD */
    needed_by: string | null
    overdue: boolean
    passes: { from: ConversationPerson; to: ConversationPerson; words: string | null; at: string }[]
    /** Closed by its asker before anybody answered, and why (#1787). */
    no_longer_needed?: { words: string | null } | null
  }
  /** What the viewer may do with it: the server's word, and the only thing that decides the buttons. `answer`: their
   *  reply would be the question's answer (#1794). `change_kind`: an edit may also say what it is, and whom a question is
   *  for and by when (#1936). */
  may: ('reply' | 'answer' | 'pass_on' | 'close' | 'close_unanswered' | 'ask_again' | 'edit' | 'change_kind' | 'delete' | 'make_ticket')[]
  /** #1896: the files it is about, by their ids among the record's. */
  files?: string[]
  /** The tickets made from it, where the page knows them. */
  became?: { table: string; row_id: string; name: string; status?: string }[]
}

/** What an edit changes; what it leaves out stays. */
export interface CommentEdit { content?: string; kind?: CommentKind; asked_of?: string; needed_by?: string | null; files?: string[] }

/** A change to the record. */
export interface ConversationChange {
  key: string
  by: ConversationPerson
  at: string
  /** What the person did, after their name: "created this". Left out where the rows below say it all. */
  did?: ReactNode
  /** Below: a row for each changed column, a reason. */
  details?: ReactNode
  /** Files put on the record, not a change to it. */
  files?: true
  acting?: ConversationComment['acting']
  /** Made by an agent, with the access token of this name (#1101). */
  agent?: string
}

/** By person: who they are beside the name (#1345), and whether the viewer may open them (yes, unless said). */
export type ConversationPeople = Record<string, { label?: PersonLabel; can_open?: boolean; name?: string } | undefined>

export interface ConversationProps {
  comments: ConversationComment[]
  changes: ConversationChange[]
  follow: FollowMode
  /** The server's word on whether the viewer may write here; without it there is no box to write in. */
  mayComment: boolean
  people?: ConversationPeople
  onComment: (comment: { kind: CommentKind; content: string; asked_of?: string; needed_by?: string; files?: string[] }) => Promise<unknown>
  /** #1896: the record's files, shown in its history and added where people comment. */
  files?: RecordFiles
  /** #1897: the person reading, who can look at what they did themselves. */
  me?: string
  /** Resolves to the reply as saved: only the server knows whether it was the answer. */
  onReply: (commentId: string, reply: { content: string; reply_as?: 'Ask Again' }) => Promise<{ reply_as?: string | null } | void>
  onPassOn: (commentId: string, pass: { to: string; words: string }) => Promise<unknown>
  /** `noLongerNeeded`: why, or nothing, for a question that still waits. */
  onClose: (commentId: string, noLongerNeeded?: string) => Promise<unknown>
  onEdit: (comment: ConversationComment, edit: CommentEdit) => Promise<unknown>
  onDelete: (comment: ConversationComment) => Promise<unknown>
  onFollow: (mode: FollowMode) => Promise<unknown>
  /** People who can open this record, by part of a name; everyone for an empty query. */
  findPeople: (query: string) => Promise<FoundPerson[]>
  /** People to suggest after an @; none are suggested without it. */
  findMentions?: (query: string) => Promise<FoundMention[]>
  onMakeTicket: (commentId: string, title: string) => Promise<unknown>
  /** Where what is not sent yet is kept (#1777); without it, it lasts as long as the panel is drawn. */
  unsent?: UnsentWords
}

const FOLLOW: { mode: FollowMode; button: string; hint: string }[] = [
  { mode: 'Following', button: 'Following', hint: 'Told about every comment here' },
  { mode: 'Only When Named', button: 'Follow', hint: 'Told about a question to you, or an @ with your name' },
  { mode: 'Muted', button: 'Muted', hint: 'Told only about a question to you, or an answer to yours' },
]

/** The entries under one day. */
interface Day { key: string; date: Date; entries: Entry[] }
type Entry = { key: string; at: string } & ({ kind: CommentKind; comment: ConversationComment; change: null } | { kind: 'Change' | 'File'; comment: null; change: ConversationChange })

/** The entries by day, days and entries both in the order given. */
function daysOf(entries: Entry[]): Day[] {
  const days: Day[] = []
  for (const entry of entries) {
    const date = new Date(entry.at)
    const key = timelineDayKey(date)
    if (days.at(-1)?.key !== key) days.push({ key, date, entries: [] })
    days.at(-1)!.entries.push(entry)
  }
  return days
}

const counted = (n: number, word: string) => (n ? [`${n} ${word}${n === 1 ? '' : 's'}`] : [])

/** What happened in a folded day: "1 change, 1 comment, 1 question waiting". */
function DaySummary({ entries }: { entries: Entry[] }) {
  const waiting = entries.filter((e) => e.comment?.question?.state === 'Open').length
  const of = (kind: Entry['kind']) => entries.filter((e) => e.kind === kind).length
  const did = [...counted(of('Change'), 'change'), ...counted(of('Comment'), 'comment'), ...counted(of('Question') - waiting, 'question'), ...counted(of('Note'), 'note'), ...counted(of('Decision'), 'decision'), ...counted(of('File'), 'attachment')]
  return (
    <span className="text-xs font-normal text-ink-subtle">
      {did.join(', ')}{did.length > 0 && waiting > 0 && ', '}{waiting > 0 && <span className="font-medium text-caution">{counted(waiting, 'question')[0]} waiting</span>}
    </span>
  )
}

/** One change. `named`: whether to say who made it, which the change before it may have said already. */
function Change({ change, named, people, side }: { change: ConversationChange; named: boolean; people: ConversationPeople; side: TimeSide }) {
  return (
    <div data-testid={change.key === 'created' ? 'activity-created' : change.files ? 'activity-file' : 'activity-version'} className={besideTimeClasses(side)}>
      <div className="flex min-w-0 flex-col gap-0.5 px-4 text-xs text-ink-muted">
        {(named || change.did) && (
          <p>
            {named && <><PersonLink person={change.by} people={people} />{change.acting && <ActingMark acting={change.acting} beside={change.by.row_id} people={people} />}{change.did && ' '}</>}
            {change.did}<AgentMark label={change.agent} />
          </p>
        )}
        {change.details}
      </div>
      <When at={change.at} />
    </div>
  )
}

/** Whether a change's maker is the one the change above it named. */
const sameMaker = (a: ConversationChange, b: ConversationChange) => a.by.row_id === b.by.row_id && a.acting?.tester === b.acting?.tester && a.agent === b.agent

const SHOWN: Record<Shown, Entry['kind'] | null> = { Everything: null, Questions: 'Question', Notes: 'Note', Decisions: 'Decision', Files: 'File', Changes: 'Change' }
/** What is shown, in words: "questions", "what you did", "changes by Ravi Nair". */
const onlyWhat = (show: Shown, by: string | null) => (show === 'Everything' ? `what ${by} did` : `${show.toLowerCase()}${by ? ` by ${by}` : ''}`)
/** A comment about files is among the files too. */
const shows = (show: Shown, { kind, comment }: Entry) => !SHOWN[show] || SHOWN[show] === kind || (show === 'Files' && Boolean(comment?.files?.length))

/** Everyone who had a hand in an entry: who wrote, changed or attached, who replied under it, and a tester who did it in
 *  another's name. */
function handsIn({ comment, change }: Entry, replies: (id: string) => ConversationComment[]): ConversationPerson[] {
  const tester = (acting: ConversationComment['acting']) => (acting ? [{ row_id: acting.tester, name: acting.tester_name ?? 'Unknown person' }] : [])
  return comment ? [comment, ...replies(comment.row_id)].flatMap((c) => [{ row_id: c.created_by, name: c.author_name }, ...tester(c.acting)]) : [change.by, ...tester(change.acting)]
}

/** The people of these entries to choose from: the one reading first, then by name. Two of one name say who they are. */
function peopleOf(entries: Entry[], replies: (id: string) => ConversationComment[], people: ConversationPeople, me?: string) {
  const names = new Map(entries.flatMap((entry) => handsIn(entry, replies)).map(({ row_id, name }) => [row_id, name]))
  const shared = (name: string) => [...names.values()].filter((other) => other === name).length > 1
  const known = (id: string) => people[id]?.label?.code ?? people[id]?.label?.email
  return [...names].sort(([a, x], [b, y]) => Number(b === me) - Number(a === me) || x.localeCompare(y))
    .map(([value, name]) => ({ value, label: value === me ? 'Me' : shared(name) && known(value) ? `${name} (${known(value)})` : name }))
}

export function Conversation({ comments, changes, follow, mayComment, people = {}, onComment, onFollow, findPeople, findMentions, unsent, files, me, ...actions }: ConversationProps) {
  const title = useId()
  const section = useRef<HTMLElement>(null)
  const [show, setShow] = useState<Shown>('Everything')
  const [person, setPerson] = useState(EVERYONE)
  const [order, setOrder] = useSavedChoice('comments.order', 'Newest first', { valid: ORDERS })
  const [folding, setFolding] = useSavedChoice('comments.days', 'Open', { valid: DAYS })
  const [side, setSide] = useSavedChoice('comments.time', 'Left', { valid: SIDES })
  /** The days the person opened or folded one by one, over what they chose for all. */
  const [own, setOwn] = useState<Record<string, boolean>>({})
  const [said, setSaid] = useState<string | null>(null)
  const following = useCall()
  const attaching = useAttaching(files, mayComment, unsent)
  const filesOf = (comment: ConversationComment) => (files?.files ?? []).filter((file) => comment.files?.includes(file.row_id))
  const spokenOf = new Set([...attaching.ids, ...comments.flatMap((c) => (c.reply_to ? [] : c.files ?? []))])
  const attached = filesAsChanges((files?.files ?? []).filter((file) => !spokenOf.has(file.row_id)), attaching.open)

  const newestFirst = order === 'Newest first'
  const replies = (id: string) => comments.filter((c) => c.reply_to === id).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  const inView = (entry: Entry) => shows(show, entry) && (person === EVERYONE || handsIn(entry, replies).some((by) => by.row_id === person))
  const entries = [
    ...comments.filter((c) => !c.reply_to).map((comment): Entry => ({ key: comment.row_id, at: comment.created_at, kind: comment.kind, comment, change: null })),
    ...changes.map((change): Entry => ({ key: `change-${change.key}`, at: change.at, kind: 'Change', comment: null, change })),
    ...attached.map((change): Entry => ({ key: change.key, at: change.at, kind: 'File', comment: null, change })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const choices = peopleOf(entries, replies, people, me), whose = choices.find((choice) => choice.value === person)?.label ?? ''
  const latest = entries.filter(inView).at(-1)
  const days = daysOf(newestFirst ? entries.reverse() : entries)
  const isOpen = (day: Day) => own[day.key] ?? (folding === 'Open' || day.entries.includes(latest!))
  /** Shows an entry of this kind by this person, on this day, whatever hides it: another kind or person being shown, or its
   *  day being folded. */
  const reveal = (kind: Entry['kind'], on: Date, by: string | undefined) => {
    setPerson((was) => (was === by ? was : EVERYONE))
    setShow((was) => (SHOWN[was] && SHOWN[was] !== kind ? 'Everything' : was))
    setOwn((was) => ({ ...was, [timelineDayKey(on)]: true }))
  }
  // A comment just posted is seen where it lands: hidden, it would look lost.
  const post: typeof onComment = async (comment) => { await onComment(comment); reveal(comment.kind, new Date(), me) }

  // A copied link opens at its comment, which arrives after the page does. Once for each link followed, so a later refresh doesn't move the page.
  const followed = useRef('')
  const [target, setTarget] = useState<string | null>(null)
  const [presses, setPresses] = useState(0)
  useEffect(() => {
    const press = () => { followed.current = ''; setPresses((n) => n + 1) }
    window.addEventListener('hashchange', press)
    return () => window.removeEventListener('hashchange', press)
  }, [])
  useEffect(() => {
    const { hash } = location
    const named = hash === followed.current ? undefined : comments.find((c) => hash === `#${commentAnchor(c.row_id)}`)
    const comment = named?.reply_to ? comments.find((c) => c.row_id === named.reply_to) : named
    if (!comment) return
    followed.current = hash
    reveal(comment.kind, new Date(comment.created_at), comment.created_by)
    setTarget(comment.row_id)
  }, [comments, presses])
  useEffect(() => {
    if (!target) return
    // The platform's own parts are drawn in shadow roots, which the document's own search doesn't reach.
    section.current?.querySelector(`#${CSS.escape(commentAnchor(target))}`)?.scrollIntoView({ block: 'center' })
    setTarget(null)
  }, [target])

  /** The changes that say who made them: the first of those one person makes one after another. */
  const naming = (day: Day) => day.entries.filter(inView).filter((entry, i, shown) => {
    const above = shown[i - 1]?.change
    return entry.change && !(above && sameMaker(above, entry.change))
  })
  // Both ends hold their place in the page's own list, so changing the order moves them and nothing in them is lost.
  const history = (
    <div key="history" className="flex flex-col gap-4">
      {days.map((day) => {
        const shown = day.entries.filter(inView)
        const open = isOpen(day)
        const heading = fmtDayHeading(day.date)
        const named = naming(day)
        const Fold = open ? ChevronDown : ChevronRight
        return (
          <section key={day.key} aria-label={heading} hidden={!shown.length} className="flex flex-col gap-2.5">
            <h3>
              <button type="button" aria-expanded={open} onClick={() => setOwn({ ...own, [day.key]: !open })}
                className="flex min-h-6 w-full items-center gap-x-2 rounded-control text-left text-[13px] font-semibold text-ink after:h-px after:min-w-4 after:flex-1 after:bg-border after:content-[''] focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:min-h-control">
                <Fold aria-hidden size={16} className="shrink-0 text-ink-subtle" />
                <span className="flex flex-wrap items-baseline gap-x-2">{heading}{!open && <DaySummary entries={shown} />}</span>
              </button>
            </h3>
            <div hidden={!open} className="flex flex-col gap-3">
              {day.entries.map((entry) => entry.comment
                ? <ConversationEntry key={entry.key} comment={entry.comment} replies={replies(entry.comment.row_id)} people={people} actions={{ ...actions, findPeople, findMentions }} hidden={!inView(entry)} time={side} unsent={unsent} record={files} onSaid={setSaid} repliesBy={person === EVERYONE ? undefined : person}
                  files={filesOf(entry.comment).length > 0 && <FileChips files={filesOf(entry.comment)} onOpen={attaching.open} />} />
                : inView(entry) && <Change key={entry.key} change={entry.change} named={named.includes(entry)} people={people} side={side} />)}
            </div>
          </section>
        )
      })}
      {!latest && <p className="text-sm text-ink-muted">{person === EVERYONE ? 'Nothing of this kind here yet.' : 'Nothing like this here.'}</p>}
    </div>
  )
  const write = (
    <div key="write" className="flex flex-col gap-3">
      {mayComment && <Writes><Composer onComment={post} findPeople={findPeople} findMentions={findMentions} unsent={unsent} attaching={attaching} onStart={() => setSaid(null)} /></Writes>}
      {attaching.problem && <Notice tone="negative">{attaching.problem}</Notice>}
      {!mayComment && attaching.uploading > 0 && <p role="status" className="text-xs text-ink-muted">Uploading…</p>}
      {attaching.input}
      {said && <Notice tone="positive">{said}</Notice>}
    </div>
  )
  // The room at its edges is for the line round a button reached with the keyboard, which a page that scrolls would cut off.
  return (
    <section ref={section} aria-labelledby={title} data-testid="activity-timeline" {...attaching.drop} className="relative flex max-w-4xl flex-col gap-3 px-1 pb-1">
      {attaching.over && <DropHere />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={title} className="text-base font-semibold text-ink">Comments And History</h2>
        <div className="flex items-center gap-2">
          <ConversationView show={show} onShow={setShow} person={person} people={choices} onPerson={setPerson} order={order} onOrder={setOrder} days={folding} onDays={(next) => { setOwn({}); setFolding(next) }} side={side} onSide={setSide} />
          <Writes><MenuButton align="right" busy={following.busy} label={FOLLOW.find((f) => f.mode === follow)!.button} icon={<ChevronDown aria-hidden data-chevron size={16} />}
            items={FOLLOW.map(({ mode, hint }) => ({ label: mode, hint, checked: mode === follow, onPick: () => void following.run(() => onFollow(mode)) }))} /></Writes>
        </div>
      </div>
      {following.refusal && <Notice tone="negative">{following.refusal}</Notice>}
      {(show !== 'Everything' || person !== EVERYONE) && (
        <p className="flex flex-wrap items-center gap-x-1 text-sm text-ink-muted">
          <span>Showing only {onlyWhat(show, person === EVERYONE ? null : person === me ? 'you' : whose)}</span><Button variant="quiet" onClick={() => { setShow('Everything'); setPerson(EVERYONE) }}>Show everything</Button>
        </p>
      )}
      {newestFirst ? [write, history] : [history, write]}
    </section>
  )
}
