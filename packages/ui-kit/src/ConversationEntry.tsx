import { useEffect, useRef, useState, type ReactNode } from 'react'
import { WrittenVia } from './AgentMark'
import { Button, textButtonClasses } from './Button'
import { Chip, statusHue } from './Chip'
import { KIND_LOOK, KindWord } from './CommentKind'
import type { ConversationComment, ConversationPeople, ConversationPerson, ConversationProps } from './Conversation'
import { MenuButton, MentionArea, PersonField, SendHint, filledIn, firstName, useCall, useSendKeys, type FoundPerson, type MenuItem } from './ConversationParts'
import { cx } from './cx'
import { Field, TextInput } from './Field'
import { fmtDate, fmtInstant, fmtShortDay, fmtTimeOfDay } from './format'
import { Ellipsis } from './icons'
import { LongValue } from './LongValue'
import { WRITE_ATTRIBUTE, Writes } from './LookOnly'
import { Notice } from './Notice'
import { ActingBy, PersonLabel } from './PersonLabel'
import { RecordLink } from './RecordLink'
import { Segmented } from './Segmented'
import type { UnsentWords } from './unsent-words'

// One comment of the comments and history panel (Conversation.tsx, #1654), with its thread and its small forms.

/** Which side of an entry its time is on. */
export type TimeSide = 'Left' | 'Right'

/** An entry of a day with its time beside it: a grid of the two, on either side (#1793). The time comes last in the
 *  page, so whoever listens to it hears what happened first. */
export const besideTimeClasses = (side: TimeSide, className?: string) => cx('grid items-baseline gap-x-2',
  side === 'Left' ? 'grid-cols-[3.75rem_minmax(0,1fr)] *:col-start-2 [&>time]:col-start-1 [&>time]:text-right' : 'grid-cols-[minmax(0,1fr)_3.75rem] *:col-start-1 [&>time]:col-start-2 [&>time]:text-right', className)

/** When something happened: the time of day, with its day where the entry isn't under one. Pointing at it says it all. */
export function When({ at, withDay = false }: { at: string; withDay?: boolean }) {
  const when = new Date(at)
  return (
    <time dateTime={when.toISOString()} title={fmtInstant(when)} data-testid="activity-time" className="row-start-1 text-xs whitespace-nowrap text-ink-subtle tabular-nums">
      {withDay && `${fmtShortDay(when)}, `}{fmtTimeOfDay(when)}
    </time>
  )
}

/** The id a copied link opens at. */
export const commentAnchor = (id: string) => `comment-${id}`

/** A person's name alone, for a line about what they did. */
export function PersonLink({ person, people }: { person: ConversationPerson; people: ConversationPeople }) {
  return <RecordLink table="Person" rowId={person.row_id} name={person.name} canOpen={people[person.row_id]?.can_open ?? true} />
}

/** The tester who made this while acting as the person beside it. */
export function ActingMark({ acting, beside, people }: { acting: NonNullable<ConversationComment['acting']>; beside: string; people: ConversationPeople }) {
  const who = (id: string, name?: string) => ({ id, name: name ?? 'Unknown person', can_open: people[id]?.can_open ?? true })
  // A change the system made in another's name during the request says whom the tester acted as.
  return <ActingBy tester={who(acting.tester, acting.tester_name)} person={acting.person_name ?? 'Unknown person'} actedAs={beside === acting.person ? undefined : who(acting.person, acting.person_name)} />
}

/** A person with who they are beside the name, where the page knows it. */
function Who({ person, people, acting }: { person: ConversationPerson; people: ConversationPeople; acting?: ConversationComment['acting'] }) {
  const known = people[person.row_id]
  return (
    <span className="[&_[data-testid=person-meta]]:text-xs">
      <PersonLabel rowId={person.row_id} name={person.name} label={known?.label} canOpen={known?.can_open ?? true} layout="inline" className="[container-type:normal]" />
      {acting && <ActingMark acting={acting} beside={person.row_id} people={people} />}
    </span>
  )
}

/** The words, with each @ that names someone as a link to them, for a reader who may open them. */
function Named({ text, mentions }: { text: string; mentions: NonNullable<ConversationComment['mentions']> }) {
  if (!mentions.length) return text
  const escaped = mentions.map((mention) => mention.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length)
  return text.split(new RegExp(`(?<![\\w.@-])(${escaped.join('|')})(?![\\w@-]|\\.\\w)`)).map((part, i) => {
    const person = i % 2 ? mentions.find((mention) => mention.text === part) : undefined
    return person ? <RecordLink key={i} table="Person" rowId={person.row_id} name={`@${person.name}`} canOpen={person.can_open ?? true} /> : part
  })
}

/** The words as written, with web addresses as links; punctuation that ends a sentence is not part of the address. */
export function Words({ comment: { content: text, mentions = [] }, strong = false }: { comment: ConversationComment; strong?: boolean }) {
  return (
    <p data-testid="comment-content" className={cx('whitespace-pre-wrap wrap-anywhere text-ink', strong ? 'text-[15px] font-medium' : 'text-sm')}>
      {text.split(/(https?:\/\/[^\s]*[^\s.,;:!?)\]'"])/).map((part, i) => i % 2
        ? <a key={i} href={part} target="_blank" rel="noreferrer" className="rounded-control text-action underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus">{part}</a>
        : <Named key={i} text={part} mentions={mentions} />)}
    </p>
  )
}

type Question = NonNullable<ConversationComment['question']>

/** Where a question stands, in small words. `mine`: it waits for the person reading. `asker`: who is to close it, when that is someone else. */
function Standing({ question, mine, asker }: { question: Question; mine: boolean; asker?: string }) {
  const { state, needed_by, overdue } = question
  const day = needed_by && fmtShortDay(new Date(`${needed_by}T00:00:00`))
  if (state === 'Open') return (
    <span className={cx('text-xs', overdue ? 'text-negative' : mine ? 'text-caution' : 'text-ink-subtle')}>
      · Waiting for {mine ? 'you' : firstName(question.with.name)}{day && (overdue ? `, overdue since ${day}` : `, by ${day}`)}
    </span>
  )
  // What no longer hurries anyone is there for whoever points at it.
  const more = [...(state === 'Answered' && asker ? [`Waiting for ${asker} to close it.`] : []), ...(needed_by ? [`It was needed by ${fmtDate(needed_by)}.`] : [])].join(' ')
  return <span title={more || undefined} className="text-xs text-ink-subtle">· {state === 'Closed' && question.no_longer_needed ? 'Closed without an answer' : state}</span>
}

function Head({ comment, people, timed = false, className }: { comment: ConversationComment; people: ConversationPeople; timed?: boolean; className?: string }) {
  const { question } = comment
  return (
    <div className={cx('flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[13px] text-ink-muted', className)}>
      {comment.kind !== 'Comment' && !comment.reply_to && <KindWord kind={comment.kind} />}
      {comment.reply_as === 'Ask Again' && <span className={cx('font-semibold', KIND_LOOK.Question.ink)}>Asked Again</span>}
      <span data-testid="comment-author"><Who person={{ row_id: comment.created_by, name: comment.author_name }} people={people} acting={comment.acting} /><WrittenVia comment={comment} /></span>
      {question && <span>for <PersonLink person={question.with} people={people} /></span>}
      {/* Only the person it is with may pass it on, so for them it waits. */}
      {question && <Standing question={question} mine={comment.may.includes('pass_on')} asker={comment.may.includes('close') ? undefined : firstName(comment.author_name)} />}
      {!timed && <span className="text-xs">· <When at={comment.created_at} withDay /></span>}
    </div>
  )
}

function Replies({ replies, people }: { replies: ConversationComment[]; people: ConversationPeople }) {
  return (
    <div className="mt-1 flex flex-col gap-2.5 border-l-2 border-border pl-3">
      {replies.map((reply) => (
        <div key={reply.row_id} role="group" aria-label={`${reply.reply_as === 'Answer' ? 'Answer' : 'Reply'} by ${reply.author_name}`} className="flex flex-col gap-0.5"><Head comment={reply} people={people} /><Words comment={reply} /></div>
      ))}
    </div>
  )
}

function QuestionLines({ question, people }: { question: Question; people: ConversationPeople }) {
  return (
    <>
      {question.passes.map((pass) => (
        <p key={pass.at} className="text-xs text-ink-muted">
          <PersonLink person={pass.from} people={people} /> passed it on to <PersonLink person={pass.to} people={people} />, <When at={pass.at} withDay />
          {pass.words && <>: “{pass.words}”</>}
        </p>
      ))}
      {question.no_longer_needed?.words && <p className="text-xs whitespace-pre-wrap wrap-anywhere text-ink-muted">No longer needed: “{question.no_longer_needed.words}”</p>}
    </>
  )
}

/** What is being written under a comment, kept by a page whose list may take the comment away meanwhile. */
export interface Draft {
  form: FormKind
  text?: string
  person?: FoundPerson | null
  newKind?: Changeable
  /** The comment's own words when writing began. */
  was?: string
}

type FormKind = 'reply' | 'ask_again' | 'pass_on' | 'close_unanswered' | 'edit' | 'change_kind' | 'ticket'
type Actions = Pick<ConversationProps, 'onReply' | 'onPassOn' | 'onClose' | 'onEdit' | 'onMakeTicket' | 'findPeople' | 'findMentions'>

/** What the person must be allowed for a form they left to be opened again. */
const NEEDS: Record<FormKind, ConversationComment['may'][number]> = {
  reply: 'reply', ask_again: 'ask_again', pass_on: 'pass_on', close_unanswered: 'close_unanswered', edit: 'edit', change_kind: 'edit', ticket: 'make_ticket',
}

/** The kinds a comment may change between; a question is asked, never made from one. */
const CHANGEABLE = ['Comment', 'Note', 'Decision'] as const
type Changeable = (typeof CHANGEABLE)[number]

/** The small form under a comment. What is typed stays until the call goes through or the person cancels. */
function EntryForm({ kind, comment, actions, draft, kept, onDraft, onDone, onCancel }: {
  kind: FormKind
  draft?: Draft
  /** The browser keeps its words until they are sent (#1777). */
  kept: boolean
  /** `written`: whether the person has put anything in it. */
  onDraft: (draft: Draft, written: boolean) => void
  comment: ConversationComment
  actions: Actions
  /** It went through; `said` tells the person what follows from it. */
  onDone: (said?: string) => void
  onCancel: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const { busy, refusal, run } = useCall()
  const oneLine = kind === 'ticket'
  const keys = useSendKeys({ oneLine })
  const [was] = useState(draft?.was ?? comment.content)
  const [first] = useState(kind === 'edit' ? was : kind === 'ticket' ? was.split(/[.?\n]/)[0]! : '')
  const [text, setText] = useState(draft?.text ?? first)
  const [person, setPerson] = useState<FoundPerson | null>(draft?.person ?? null)
  const [newKind, setNewKind] = useState(draft?.newKind ?? comment.kind as Changeable)
  const keep = useRef(onDraft)
  keep.current = onDraft
  const written = (text.trim() !== '' && text !== first) || person !== null || (kind === 'change_kind' && newKind !== comment.kind)
  useEffect(() => { keep.current({ form: kind, text, person, newKind, was }, written) }, [kind, text, person, newKind, was, written])
  // Words there already are gone on with: the caret starts after them, not before.
  useEffect(() => {
    const words = kind === 'edit' ? box.current!.querySelector('textarea') : null
    words?.setSelectionRange(words.value.length, words.value.length)
  }, [kind])
  const asker = firstName(comment.author_name)
  // Whether the reply was the answer: somebody else's may have come first.
  const answered = useRef(false)
  const id = comment.row_id
  const content = text.trim()

  const FORMS: Record<FormKind, { label: string; hint?: string; button: string; send: () => Promise<unknown>; said?: string }> = {
    reply: {
      label: 'Your Reply', button: 'Reply', send: async () => { answered.current = (await actions.onReply(id, { content }))?.reply_as === 'Answer' },
      ...(comment.may.includes('answer') && { hint: `${asker} is told, and closes the question once satisfied.` }),
    },
    ask_again: {
      label: 'What Is Still Missing?', hint: `The question opens again for ${firstName(comment.question?.with.name ?? '')}.`, button: 'Ask Again',
      send: () => actions.onReply(id, { content, reply_as: 'Ask Again' }),
    },
    pass_on: {
      label: 'A Word For Them (Optional)', button: 'Pass On',
      hint: `The question moves to their list. ${asker} sees who has it now. Someone who can’t open this record can’t be chosen.`,
      send: () => actions.onPassOn(id, { to: person!.row_id, words: content }), said: `Passed on to ${firstName(person?.label ?? '')}.`,
    },
    close_unanswered: {
      label: 'Why It Is No Longer Needed (Optional)', hint: `${firstName(comment.question?.with.name ?? '')} is told that no answer is needed.`, button: 'Close Question',
      send: () => actions.onClose(id, content), said: 'Question closed.',
    },
    edit: { label: `Your ${comment.kind}`, button: 'Save', send: () => actions.onEdit(comment, { content }) },
    change_kind: { label: 'Its Kind', button: 'Save', send: () => actions.onEdit(comment, { kind: newKind }) },
    ticket: {
      label: 'Ticket Title', button: 'Make The Ticket', send: () => actions.onMakeTicket(id, content),
      hint: 'The comment’s words go in as the description. The comment then shows the new ticket, and it links back here.',
    },
  }
  const form = FORMS[kind]
  const optional = kind === 'pass_on' || kind === 'close_unanswered'
  async function save() {
    if (!filledIn(box.current) || (!content && !optional && kind !== 'change_kind')) return
    if (await run(form.send)) onDone(answered.current ? `Answered. ${asker} can now close it or ask again.` : form.said)
  }
  const field = { value: text, readOnly: busy, required: !optional, autoFocus: kind !== 'pass_on' && !draft }
  return (
    <div ref={box} onKeyDown={keys.onKeyDown} className="flex flex-col gap-2" data-words-kept={kept ? '' : undefined}>
      {kind === 'pass_on' && <PersonField label="Who Knows The Answer?" chosen={person} onChoose={setPerson} findPeople={actions.findPeople} disabled={busy} />}
      {kind === 'change_kind'
        ? <Segmented label={form.label} value={newKind} onChange={(next) => { if (!busy) setNewKind(next) }} options={CHANGEABLE.map((value) => ({ value, label: value }))} />
        : (
          <Field label={form.label} hint={form.hint}>
            {oneLine
              ? <TextInput {...field} onChange={(event) => setText(event.target.value)} />
              : <MentionArea {...field} onText={setText} findMentions={kind === 'close_unanswered' ? undefined : actions.findMentions} />}
          </Field>
        )}
      {kind === 'edit' && !busy && comment.content !== was && <Notice tone="caution">This {comment.kind.toLowerCase()} was changed after you began. Save puts your words in place of the ones above.</Notice>}
      {refusal && <Notice tone="negative">{refusal}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        <Button {...keys.button} variant="primary" loading={busy} disabled={kind === 'change_kind' && newKind === comment.kind} onClick={save}>{form.button}</Button>
        <Button disabled={busy} onClick={onCancel}>Cancel</Button>
        {kind !== 'change_kind' && <SendHint oneLine={oneLine} verb={kind === 'edit' ? 'save' : kind === 'close_unanswered' ? 'close' : 'send'} />}
      </div>
    </div>
  )
}

export function ConversationEntry({ comment, replies, people, actions, hidden = false, time, page, draft, onDraft, unsent, onSaid, files, repliesBy }: {
  comment: ConversationComment
  /** The files it is about, as the panel draws them. */
  files?: ReactNode
  /** Only this person's entries are shown, so a reply of theirs is not left folded away (#1897). */
  repliesBy?: string
  replies: ConversationComment[]
  people: ConversationPeople
  actions: Actions
  /** Filtered out: kept on the page unseen, so a reply being written is not lost. */
  hidden?: boolean
  /** Under its day, with its time on this side; without it the comment says its day and time itself. */
  time?: TimeSide
  /** Where its record is, for a copied link, when this is not the record's own page. */
  page?: string
  /** Kept by the page; without them a form lives as long as the comment is drawn. */
  draft?: Draft
  onDraft?: (draft: Draft | null) => void
  /** Where what is not sent yet is kept (#1777), for the next time the comment is drawn. */
  unsent?: UnsentWords
  /** A line about what was just done, or null as something new begins. */
  onSaid: (said: string | null) => void
}) {
  const left = draft ?? unsent?.of<Draft>(comment.row_id)
  const [form, setForm] = useState<FormKind | null>(draft?.form ?? null)
  // Opened again as it was left, once the server has said the person may still use it.
  if (!form && left && comment.may.includes(NEEDS[left.form])) setForm(left.form)
  const [threadOpen, setThreadOpen] = useState(false)
  const closing = useCall()
  const { question, may } = comment
  // An answer, and what was still missing from it, are the question's own; anything else said is folded.
  const answers = replies.filter((r) => r.reply_as)
  const rest = replies.filter((r) => !r.reply_as)
  useEffect(() => { if (repliesBy && rest.some((r) => r.created_by === repliesBy || r.acting?.tester === repliesBy)) setThreadOpen(true) }, [repliesBy]) // eslint-disable-line react-hooks/exhaustive-deps

  const start = (kind: FormKind) => { onSaid(null); setForm(kind) }
  const leave = () => { setForm(null); onDraft?.(null); unsent?.keep(comment.row_id, null) }
  /** The keyboard goes back to the comment when its form is cancelled, not to the top of the page. */
  const tools = useRef<HTMLDivElement>(null)
  const [cancelled, setCancelled] = useState(false)
  useEffect(() => {
    if (!cancelled) return
    tools.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus()
    setCancelled(false)
  }, [cancelled])
  function done(said?: string) {
    if ((form === 'reply' && !said) || form === 'ask_again') setThreadOpen(true)
    leave()
    onSaid(said ?? null)
  }
  async function close() {
    onSaid(null)
    if (await closing.run(() => actions.onClose(comment.row_id))) onSaid('Question closed.')
  }
  async function copyLink() {
    onSaid(null)
    if (await closing.run(() => navigator.clipboard.writeText(`${(page ? new URL(page, location.href).href : location.href).split('#')[0]}#${commentAnchor(comment.row_id)}`))) onSaid('Link copied.')
  }
  const more: MenuItem[] = [
    ...(may.includes('pass_on') ? [{ label: 'Pass On', writes: true, onPick: () => start('pass_on') }] : []),
    ...(may.includes('make_ticket') ? [{ label: 'Turn Into A Ticket', writes: true, onPick: () => start('ticket') }] : []),
    { label: 'Copy Link', onPick: copyLink },
    ...(may.includes('edit') ? [{ label: 'Edit', writes: true, onPick: () => start('edit') }] : []),
    ...(may.includes('edit') && comment.kind !== 'Question' ? [{ label: 'Change Its Kind', writes: true, onPick: () => start('change_kind') }] : []),
  ]
  // What only looks (Show Replies, Copy Link) works while viewing as someone; the rest explains instead.
  const writes = { [WRITE_ATTRIBUTE]: '' }
  const link = { type: 'button' as const, disabled: closing.busy, className: textButtonClasses() }
  // Under a question that waits for the reader; anywhere else Reply is there when wanted.
  const replyWaits = may.includes('reply') && may.includes('pass_on')
  const links = [
    rest.length > 0 && <button key="replies" {...link} aria-expanded={threadOpen} onClick={() => setThreadOpen(!threadOpen)}>{threadOpen ? 'Hide' : 'Show'} {rest.length} {rest.length === 1 ? 'Reply' : 'Replies'}</button>,
    may.includes('close_unanswered') && <button key="close_unanswered" {...link} {...writes} onClick={() => start('close_unanswered')}>Close Question</button>,
    may.includes('close') && <button key="close" {...link} {...writes} aria-busy={closing.busy || undefined} onClick={close}>Close Question</button>,
    may.includes('ask_again') && <button key="ask_again" {...link} {...writes} onClick={() => start('ask_again')}>Ask Again</button>,
    replyWaits && <button key="reply" {...link} {...writes} onClick={() => start('reply')}>Reply</button>,
  ].filter(Boolean)
  const replyFloats = may.includes('reply') && !replyWaits
  return (
    <article data-testid="activity-comment" id={commentAnchor(comment.row_id)} aria-label={`${comment.kind} by ${comment.author_name}`} hidden={hidden}
      className={time && besideTimeClasses(time)}>
      <div className={cx('group/entry relative flex min-w-0 flex-col gap-0.5', KIND_LOOK[comment.kind].frame)}>
        {/* Its first line leaves room for what shows at its end. */}
        <Head comment={comment} people={people} timed={!!time} className={form ? undefined : replyFloats ? 'pointer-fine:pr-22' : 'pointer-fine:pr-8'} />
        {question ? <div className="text-[13px]"><LongValue lines={2} className=""><Words comment={comment} /></LongValue></div> : <Words comment={comment} strong={comment.kind === 'Decision'} />}
        {files && <div className="py-1">{files}</div>}
        {question && <QuestionLines question={question} people={people} />}
        {answers.length > 0 && <Replies replies={answers} people={people} />}
        {comment.became?.map((record) => (
          <p key={record.row_id} className="text-sm text-ink-muted">
            Became <RecordLink table={record.table} rowId={record.row_id} name={record.name} detail={record.row_id} />
            {record.status && <>{' '}<Chip hue={statusHue(record.status) ?? 'grey'}>{record.status}</Chip></>}
          </p>
        ))}
        {threadOpen && rest.length > 0 && <Replies replies={rest} people={people} />}
        {form
          ? <Writes><EntryForm kept={Boolean(unsent)} key={form} kind={form} comment={comment} actions={actions} draft={left?.form === form ? left : undefined}
            onDraft={(next, written) => { onDraft?.(next); unsent?.keep(comment.row_id, written ? next : null) }} onDone={done} onCancel={() => { leave(); setCancelled(true) }} /></Writes>
          : (
            <div className={cx('flex flex-wrap items-center gap-x-3.5', !links.length && 'pointer-fine:contents')}>
              {links}
              {/* Under a mouse these sit at the top right, and show when the comment is pointed at or holds the keyboard. */}
              <div ref={tools} className={cx('flex items-center gap-0.5 rounded-control bg-surface', !links.length && 'pointer-coarse:-ml-2',
                'pointer-fine:absolute pointer-fine:top-(--tools) pointer-fine:right-1.5 pointer-fine:opacity-0 pointer-fine:group-focus-within/entry:opacity-100 pointer-fine:group-hover/entry:opacity-100')}>
                {replyFloats && <button type="button" {...writes} disabled={closing.busy} onClick={() => start('reply')} className={textButtonClasses({ quiet: true })}>Reply</button>}
                <MenuButton label="More" small align="right" icon={<Ellipsis aria-hidden size={16} />} items={more} busy={closing.busy} />
              </div>
            </div>
          )}
        {!form && closing.refusal && <Notice tone="negative">{closing.refusal}</Notice>}
      </div>
      {time && <When at={comment.created_at} />}
    </article>
  )
}
