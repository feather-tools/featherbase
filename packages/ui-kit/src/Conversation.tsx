import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { PersonLabel } from 'shared'
import { Button } from './Button'
import { cardClasses } from './Card'
import { ActingMark, ConversationEntry, PersonLink, When, besideTimeClasses, commentAnchor, type TimeSide } from './ConversationEntry'
import { MentionArea, MenuButton, PersonField, SendHint, filledIn, useCall, useSendKeys, type FoundMention, type FoundPerson } from './ConversationParts'
import { ConversationView, DAYS, ORDERS, SIDES, type Shown } from './ConversationView'
import { Field, TextInput } from './Field'
import { fmtDayHeading, timelineDayKey } from './format'
import { ChevronDown, ChevronRight } from './icons'
import { Writes } from './LookOnly'
import { Notice } from './Notice'
import { useSavedChoice } from './saved-choice'
import { Segmented } from './Segmented'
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
   *  reply would be the question's answer (#1794). */
  may: ('reply' | 'answer' | 'pass_on' | 'close' | 'close_unanswered' | 'ask_again' | 'edit' | 'make_ticket')[]
  /** The tickets made from it, where the page knows them. */
  became?: { table: string; row_id: string; name: string; status?: string }[]
}

/** A change to the record. */
export interface ConversationChange {
  key: string
  by: ConversationPerson
  at: string
  /** What the person did, after their name: "created this". Left out where the rows below say it all. */
  did?: ReactNode
  /** Below: a row for each changed column, a reason. */
  details?: ReactNode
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
  onComment: (comment: { kind: CommentKind; content: string; asked_of?: string; needed_by?: string }) => Promise<unknown>
  /** Resolves to the reply as saved: only the server knows whether it was the answer. */
  onReply: (commentId: string, reply: { content: string; reply_as?: 'Ask Again' }) => Promise<{ reply_as?: string | null } | void>
  onPassOn: (commentId: string, pass: { to: string; words: string }) => Promise<unknown>
  /** `noLongerNeeded`: why, or nothing, for a question that still waits. */
  onClose: (commentId: string, noLongerNeeded?: string) => Promise<unknown>
  onEdit: (comment: ConversationComment, edit: { content?: string; kind?: Exclude<CommentKind, 'Question'> }) => Promise<unknown>
  onFollow: (mode: FollowMode) => Promise<unknown>
  /** People who can open this record, by part of a name; everyone for an empty query. */
  findPeople: (query: string) => Promise<FoundPerson[]>
  /** People to suggest after an @; none are suggested without it. */
  findMentions?: (query: string) => Promise<FoundMention[]>
  onMakeTicket: (commentId: string, title: string) => Promise<unknown>
  /** Where what is not sent yet is kept (#1777); without it, it lasts as long as the panel is drawn. */
  unsent?: UnsentWords
}

const KINDS: Record<CommentKind, { placeholder: string; button: string }> = {
  Comment: { placeholder: 'Write a comment. Use @ to name someone.', button: 'Comment' },
  Question: { placeholder: 'What do you want to know?', button: 'Ask' },
  Note: { placeholder: 'A link, a number, an idea worth finding again', button: 'Keep Note' },
  Decision: { placeholder: 'What was decided?', button: 'Record Decision' },
}

/** The writing box as it was left, under this name among the record's boxes. */
const NEW = 'new'
interface NewComment { kind: CommentKind; text: string; person: FoundPerson | null; neededBy: string }

function Composer({ onComment, findPeople, findMentions, unsent, onStart, onPosted }: Pick<ConversationProps, 'onComment' | 'findPeople' | 'findMentions' | 'unsent'> & { onStart: () => void; onPosted: () => void }) {
  const box = useRef<HTMLElement>(null)
  const { busy, refusal, run } = useCall()
  const keys = useSendKeys()
  const [left] = useState(() => unsent?.of<NewComment>(NEW))
  const [kind, setKind] = useState<CommentKind>(left?.kind ?? 'Comment')
  const [text, setText] = useState(left?.text ?? '')
  const [person, setPerson] = useState<FoundPerson | null>(left?.person ?? null)
  const [neededBy, setNeededBy] = useState(left?.neededBy ?? '')
  useEffect(() => { unsent?.keep(NEW, text.trim() ? { kind, text, person, neededBy } satisfies NewComment : null) }, [unsent, kind, text, person, neededBy])
  const { placeholder, button } = KINDS[kind]

  async function post() {
    const content = text.trim()
    if (!filledIn(box.current) || !content) return
    onStart()
    const sent = await run(() => onComment({
      kind, content,
      ...(kind === 'Question' && { asked_of: person!.row_id, ...(neededBy && { needed_by: neededBy }) }),
    }))
    if (!sent) return
    // said here too: the person may have left the page while it was on its way
    unsent?.keep(NEW, null)
    onPosted()
  }
  return (
    <section ref={box} onKeyDown={keys.onKeyDown} aria-label="Write" className={cardClasses('flex flex-col gap-2 px-4 py-3.5')}>
      <Segmented label="Kind" value={kind} onChange={setKind} options={(Object.keys(KINDS) as CommentKind[]).map((value) => ({ value, label: value }))} />
      <MentionArea aria-label={placeholder} placeholder={placeholder} required readOnly={busy} data-testid="comment-input" value={text} onText={setText} findMentions={findMentions} />
      {kind === 'Question' && (
        <>
          <div className="grid grid-cols-[1fr_12rem] gap-3">
            <PersonField label="Who Is It For?" chosen={person} onChoose={setPerson} findPeople={findPeople} disabled={busy} />
            <Field label="Needed By (Optional)">
              <TextInput type="date" disabled={busy} value={neededBy} onChange={(event) => setNeededBy(event.target.value)} />
            </Field>
          </div>
          <p className="text-sm text-ink-muted">They are told now. If there is a date and nobody has answered by then, both of you get a reminder.</p>
        </>
      )}
      {refusal && <Notice tone="negative">{refusal}</Notice>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <SendHint />
        <Button {...keys.button} variant="primary" loading={busy} data-testid="comment-submit" onClick={post}>{button}</Button>
      </div>
    </section>
  )
}

const FOLLOW: { mode: FollowMode; button: string; hint: string }[] = [
  { mode: 'Following', button: 'Following', hint: 'Told about every comment here' },
  { mode: 'Only When Named', button: 'Follow', hint: 'Told about a question to you, or an @ with your name' },
  { mode: 'Muted', button: 'Muted', hint: 'Told only about a question to you, or an answer to yours' },
]

/** The entries under one day. */
interface Day { key: string; date: Date; entries: Entry[] }
type Entry = { key: string; at: string } & ({ kind: CommentKind; comment: ConversationComment; change: null } | { kind: 'Change'; comment: null; change: ConversationChange })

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
  const did = [...counted(of('Change'), 'change'), ...counted(of('Comment'), 'comment'), ...counted(of('Question') - waiting, 'question'), ...counted(of('Note'), 'note'), ...counted(of('Decision'), 'decision')]
  return (
    <span className="text-xs font-normal text-ink-subtle">
      {did.join(', ')}{did.length > 0 && waiting > 0 && ', '}{waiting > 0 && <span className="font-medium text-caution">{counted(waiting, 'question')[0]} waiting</span>}
    </span>
  )
}

/** One change. `named`: whether to say who made it, which the change before it may have said already. */
function Change({ change, named, people, side }: { change: ConversationChange; named: boolean; people: ConversationPeople; side: TimeSide }) {
  return (
    <div data-testid={change.key === 'created' ? 'activity-created' : 'activity-version'} className={besideTimeClasses(side)}>
      <div className="flex min-w-0 flex-col gap-0.5 px-4 text-xs text-ink-muted">
        {(named || change.did) && (
          <p>
            {named && <><PersonLink person={change.by} people={people} />{change.acting && <ActingMark acting={change.acting} beside={change.by.row_id} people={people} />}{change.did && ' '}</>}
            {change.did}{change.agent && <>{' '}<span data-testid="activity-via" className="rounded-full bg-subtle px-1.5 py-px text-ink-subtle wrap-anywhere">via {change.agent}</span></>}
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

const SHOWN: Record<Shown, Entry['kind'] | null> = { Everything: null, Questions: 'Question', Notes: 'Note', Decisions: 'Decision', Changes: 'Change' }

export function Conversation({ comments, changes, follow, mayComment, people = {}, onComment, onFollow, findPeople, findMentions, unsent, ...actions }: ConversationProps) {
  const title = useId()
  const section = useRef<HTMLElement>(null)
  const [show, setShow] = useState<Shown>('Everything')
  const [order, setOrder] = useSavedChoice('comments.order', 'Newest first', { valid: ORDERS })
  const [folding, setFolding] = useSavedChoice('comments.days', 'Open', { valid: DAYS })
  const [side, setSide] = useSavedChoice('comments.time', 'Left', { valid: SIDES })
  /** The days the person opened or folded one by one, over what they chose for all. */
  const [own, setOwn] = useState<Record<string, boolean>>({})
  const [said, setSaid] = useState<string | null>(null)
  const [posted, setPosted] = useState(0)
  const following = useCall()

  const newestFirst = order === 'Newest first'
  const inView = ({ kind }: Entry) => !SHOWN[show] || SHOWN[show] === kind
  const entries = [
    ...comments.filter((c) => !c.reply_to).map((comment): Entry => ({ key: comment.row_id, at: comment.created_at, kind: comment.kind, comment, change: null })),
    ...changes.map((change): Entry => ({ key: `change-${change.key}`, at: change.at, kind: 'Change', comment: null, change })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const latest = entries.filter(inView).at(-1)
  const days = daysOf(newestFirst ? entries.reverse() : entries)
  const isOpen = (day: Day) => own[day.key] ?? (folding === 'Open' || day.entries.includes(latest!))
  const replies = (id: string) => comments.filter((c) => c.reply_to === id).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))

  // A copied link opens at its comment, which arrives after the page does, whatever hides it: another kind being shown,
  // or its day being folded. Once for each link followed, so a later refresh doesn't move the page.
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
    setShow((was) => (SHOWN[was] && SHOWN[was] !== comment.kind ? 'Everything' : was))
    setOwn((was) => ({ ...was, [timelineDayKey(new Date(comment.created_at))]: true }))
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
                ? <ConversationEntry key={entry.key} comment={entry.comment} replies={replies(entry.comment.row_id)} people={people} actions={{ ...actions, findPeople, findMentions }} hidden={!inView(entry)} time={side} unsent={unsent} onSaid={setSaid} />
                : inView(entry) && <Change key={entry.key} change={entry.change} named={named.includes(entry)} people={people} side={side} />)}
            </div>
          </section>
        )
      })}
      {!latest && <p className="text-sm text-ink-muted">Nothing of this kind here yet.</p>}
    </div>
  )
  const write = (
    <div key="write" className="flex flex-col gap-3">
      {mayComment && <Writes><Composer key={posted} onComment={onComment} findPeople={findPeople} findMentions={findMentions} unsent={unsent} onStart={() => setSaid(null)} onPosted={() => setPosted(posted + 1)} /></Writes>}
      {said && <Notice tone="positive">{said}</Notice>}
    </div>
  )
  return (
    <section ref={section} aria-labelledby={title} data-testid="activity-timeline" className="flex max-w-4xl flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={title} className="text-base font-semibold text-ink">Comments And History</h2>
        <div className="flex items-center gap-2">
          <ConversationView show={show} onShow={setShow} order={order} onOrder={setOrder} days={folding} onDays={(next) => { setOwn({}); setFolding(next) }} side={side} onSide={setSide} />
          <Writes><MenuButton align="right" busy={following.busy} label={FOLLOW.find((f) => f.mode === follow)!.button} icon={<ChevronDown aria-hidden data-chevron size={16} />}
            items={FOLLOW.map(({ mode, hint }) => ({ label: mode, hint, checked: mode === follow, onPick: () => void following.run(() => onFollow(mode)) }))} /></Writes>
        </div>
      </div>
      {following.refusal && <Notice tone="negative">{following.refusal}</Notice>}
      {show !== 'Everything' && (
        <p className="flex flex-wrap items-center gap-x-1 text-sm text-ink-muted">
          <span>Showing only {show.toLowerCase()}</span><Button variant="quiet" onClick={() => setShow('Everything')}>Show everything</Button>
        </p>
      )}
      {newestFirst ? [write, history] : [history, write]}
    </section>
  )
}
