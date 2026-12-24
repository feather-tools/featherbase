import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { PersonLabel } from 'shared'
import { Button } from './Button'
import { cardClasses } from './Card'
import { ActingMark, ConversationEntry, PersonLink, commentAnchor } from './ConversationEntry'
import { MentionArea, MenuButton, PersonField, SendHint, filledIn, useCall, useSendKeys, type FoundMention, type FoundPerson } from './ConversationParts'
import { Field, Select, TextInput } from './Field'
import { fmtInstant } from './format'
import { ChevronDown } from './icons'
import { Writes } from './LookOnly'
import { Notice } from './Notice'
import { Segmented } from './Segmented'
import type { UnsentWords } from './unsent-words'

// #1654: the comments and history of one record, the same panel on every page: what was asked, noted, decided and
// changed, in the order it happened, and the box to write the next. The agreed design: docs/design/mockups/comments/.
//
// It draws and asks; it fetches nothing. The page gives what the server answered and what to call. A call's promise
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
  /** A note only its writer sees. */
  only_me: boolean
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

/** A change to the record, already in words: "changed Status from New to In progress". */
export interface ConversationChange {
  key: string
  by: ConversationPerson
  at: string
  content: ReactNode
  /** Under the line: each of several changes, a reason. */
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
  onComment: (comment: { kind: CommentKind; content: string; asked_of?: string; needed_by?: string; only_me?: boolean }) => Promise<unknown>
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
interface NewComment { kind: CommentKind; text: string; person: FoundPerson | null; neededBy: string; seenBy: string }

function Composer({ onComment, findPeople, findMentions, unsent, onStart, onPosted }: Pick<ConversationProps, 'onComment' | 'findPeople' | 'findMentions' | 'unsent'> & { onStart: () => void; onPosted: () => void }) {
  const box = useRef<HTMLElement>(null)
  const { busy, refusal, run } = useCall()
  const keys = useSendKeys()
  const [left] = useState(() => unsent?.of<NewComment>(NEW))
  const [kind, setKind] = useState<CommentKind>(left?.kind ?? 'Comment')
  const [text, setText] = useState(left?.text ?? '')
  const [person, setPerson] = useState<FoundPerson | null>(left?.person ?? null)
  const [neededBy, setNeededBy] = useState(left?.neededBy ?? '')
  const [seenBy, setSeenBy] = useState(left?.seenBy ?? 'all')
  useEffect(() => { unsent?.keep(NEW, text.trim() ? { kind, text, person, neededBy, seenBy } satisfies NewComment : null) }, [unsent, kind, text, person, neededBy, seenBy])
  const { placeholder, button } = KINDS[kind]

  async function post() {
    const content = text.trim()
    if (!filledIn(box.current) || !content) return
    onStart()
    const sent = await run(() => onComment({
      kind, content,
      ...(kind === 'Question' && { asked_of: person!.row_id, ...(neededBy && { needed_by: neededBy }) }),
      ...(kind === 'Note' && seenBy === 'me' && { only_me: true }),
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select aria-label="Seen by" className="w-76" disabled={busy} value={kind === 'Note' ? seenBy : 'all'} onChange={(event) => setSeenBy(event.target.value)}>
          <option value="all">Seen by: Everyone who can open this</option>
          {kind === 'Note' && <option value="me">Seen by: Only me</option>}
        </Select>
        <div className="flex items-center gap-2">
          <SendHint />
          <Button {...keys.button} variant="primary" loading={busy} data-testid="comment-submit" onClick={post}>{button}</Button>
        </div>
      </div>
    </section>
  )
}

const FOLLOW: { mode: FollowMode; button: string; hint: string }[] = [
  { mode: 'Following', button: 'Following', hint: 'Told about every comment here' },
  { mode: 'Only When Named', button: 'Follow', hint: 'Told about a question to you, or an @ with your name' },
  { mode: 'Muted', button: 'Muted', hint: 'Told only about a question to you, or an answer to yours' },
]

type Shown = 'Everything' | 'Questions' | 'Notes' | 'Decisions' | 'Changes'
const SHOWN: Record<Shown, CommentKind | 'Change' | null> = { Everything: null, Questions: 'Question', Notes: 'Note', Decisions: 'Decision', Changes: 'Change' }

export function Conversation({ comments, changes, follow, mayComment, people = {}, onComment, onFollow, findPeople, findMentions, unsent, ...actions }: ConversationProps) {
  const title = useId()
  const section = useRef<HTMLElement>(null)
  const [show, setShow] = useState<Shown>('Everything')
  const [said, setSaid] = useState<string | null>(null)
  const [posted, setPosted] = useState(0)
  const following = useCall()

  const lines = [
    ...comments.filter((c) => !c.reply_to).map((comment) => ({ key: comment.row_id, at: comment.created_at, kind: comment.kind, comment, change: null })),
    ...changes.map((change) => ({ key: `change-${change.key}`, at: change.at, kind: 'Change' as const, comment: null, change })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const inView = (kind: CommentKind | 'Change') => !SHOWN[show] || SHOWN[show] === kind
  const replies = (id: string) => comments.filter((c) => c.reply_to === id).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))

  // A copied link opens at its comment, which arrives after the page does; once, so a later refresh doesn't move it.
  const arrived = useRef(false)
  useEffect(() => {
    const target = comments.find((c) => location.hash === `#${commentAnchor(c.row_id)}`)
    if (arrived.current || !target) return
    arrived.current = true
    // The platform's own parts are drawn in shadow roots, which the document's own search doesn't reach.
    section.current?.querySelector(`#${CSS.escape(commentAnchor(target.reply_to ?? target.row_id))}`)?.scrollIntoView({ block: 'center' })
  }, [comments])

  return (
    <section ref={section} aria-labelledby={title} data-testid="activity-timeline" className="flex max-w-4xl flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={title} className="text-base font-semibold text-ink">Comments And History</h2>
        <Writes><MenuButton align="right" busy={following.busy} label={FOLLOW.find((f) => f.mode === follow)!.button} icon={<ChevronDown aria-hidden data-chevron size={16} />}
          items={FOLLOW.map(({ mode, hint }) => ({ label: mode, hint, checked: mode === follow, onPick: () => void following.run(() => onFollow(mode)) }))} /></Writes>
      </div>
      {following.refusal && <Notice tone="negative">{following.refusal}</Notice>}
      <Segmented label="Show" className="max-w-full flex-wrap" value={show} onChange={setShow} options={(Object.keys(SHOWN) as Shown[]).map((value) => ({ value, label: value }))} />
      {lines.map(({ key, kind, comment, change }) => comment
        ? <ConversationEntry key={key} comment={comment} replies={replies(comment.row_id)} people={people} actions={{ ...actions, findPeople, findMentions }} hidden={!inView(kind)} unsent={unsent} onSaid={setSaid} />
        : (
          <div key={key} hidden={!inView(kind)} data-testid={change.key === 'created' ? 'activity-created' : 'activity-version'} className="px-4 text-xs text-ink-muted">
            <PersonLink person={change.by} people={people} />
            {change.acting && <ActingMark acting={change.acting} beside={change.by.row_id} people={people} />}{' '}
            {change.content}{change.agent && <>{' '}<span data-testid="activity-via" className="rounded-full bg-subtle px-1.5 py-px text-ink-subtle wrap-anywhere">via {change.agent}</span></>} · <span className="whitespace-nowrap" data-testid="activity-time">{fmtInstant(change.at)}</span>
            {change.details}
          </div>
        ))}
      {!lines.some((line) => inView(line.kind)) && <p className="text-sm text-ink-muted">Nothing of this kind here yet.</p>}
      {mayComment && <Writes><Composer key={posted} onComment={onComment} findPeople={findPeople} findMentions={findMentions} unsent={unsent} onStart={() => setSaid(null)} onPosted={() => setPosted(posted + 1)} /></Writes>}
      {said && <Notice tone="positive">{said}</Notice>}
    </section>
  )
}
