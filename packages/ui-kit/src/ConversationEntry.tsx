import { useEffect, useRef, useState, type ReactNode } from 'react'
import { WrittenVia } from './AgentMark'
import { Button, textButtonClasses } from './Button'
import { Chip, statusHue } from './Chip'
import { KIND_LOOK, KindWord } from './CommentKind'
import type { RecordFiles } from './AttachFiles'
import type { ConversationComment, ConversationPeople, ConversationPerson, ConversationProps } from './Conversation'
import { MenuButton, MentionArea, PersonField, SendHint, filledIn, firstName, useCall, useSendKeys, type FoundPerson, type MenuItem } from './ConversationParts'
import { cx } from './cx'
import { EditComment, type EditDraft } from './EditComment'
import { Field, TextInput } from './Field'
import { fmtDate, fmtInstant, fmtShortDay, fmtTimeOfDay } from './format'
import { Ellipsis } from './icons'
import { LongValue } from './LongValue'
import { WRITE_ATTRIBUTE, Writes } from './LookOnly'
import { Notice } from './Notice'
import { ActingBy, PersonLabel } from './PersonLabel'
import { RecordLink } from './RecordLink'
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

/** Where a question stands that nobody is asked any more. A reply is the answer once its asker says so (#1936). */
export const questionWords = ({ state, no_longer_needed }: Question) => (state === 'Closed' ? (no_longer_needed ? 'No longer needed' : 'Answered') : state === 'Answered' ? 'Replied' : 'Waiting')

/** Where a question stands, in small words. `mine`: it waits for the person reading. `asker`: who is to mark it as answered, when that is someone else. */
function Standing({ question, mine, asker }: { question: Question; mine: boolean; asker?: string }) {
  const { state, needed_by, overdue } = question
  const day = needed_by && fmtShortDay(new Date(`${needed_by}T00:00:00`))
  if (state === 'Open') return (
    <span className={cx('text-xs', overdue ? 'text-negative' : mine ? 'text-caution' : 'text-ink-subtle')}>
      · Waiting for {mine ? 'you' : firstName(question.with.name)}{day && (overdue ? `, overdue since ${day}` : `, by ${day}`)}
    </span>
  )
  // What no longer hurries anyone is there for whoever points at it.
  const more = [...(state === 'Answered' && asker ? [`Waiting for ${asker} to mark it as answered.`] : []), ...(needed_by ? [`It was needed by ${fmtDate(needed_by)}.`] : [])].join(' ')
  return <span title={more || undefined} className="text-xs text-ink-subtle">· {questionWords(question)}</span>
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
      {comment.edited_at && <span className="text-xs text-ink-subtle" data-testid="comment-edited" title={`Edited ${fmtInstant(new Date(comment.edited_at))}. The words it had are in the history.`}>· edited {fmtShortDay(new Date(comment.edited_at))}, {fmtTimeOfDay(new Date(comment.edited_at))}</span>}
    </div>
  )
}

type ReplyActions = Pick<Actions, 'onEdit' | 'onDelete' | 'findPeople' | 'findMentions'>

function Replies({ replies, ...rest }: { replies: ConversationComment[]; people: ConversationPeople; actions: ReplyActions; unsent?: UnsentWords; onSaid: (said: string | null) => void }) {
  return <div className="mt-1 flex flex-col gap-2.5 border-l-2 border-border pl-3">{replies.map((reply) => <Reply key={reply.row_id} reply={reply} {...rest} />)}</div>
}

/** One reply, which its writer edits and deletes from its own menu (#1936). */
function Reply({ reply, people, actions, unsent, onSaid }: { reply: ConversationComment; people: ConversationPeople; actions: ReplyActions; unsent?: UnsentWords; onSaid: (said: string | null) => void }) {
  const left = unsent?.of<EditDraft>(reply.row_id)
  const [form, setForm] = useState<'edit' | 'delete' | null>(left && reply.may.includes('edit') ? 'edit' : null)
  const line = useRef<HTMLDivElement>(null)
  const start = (next: 'edit' | 'delete') => { onSaid(null); setForm(next) }
  const leave = (said: string | null = null) => { unsent?.keep(reply.row_id, null); setForm(null); onSaid(said) }
  const cancel = () => { leave(); requestAnimationFrame(() => line.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus()) }
  const items: MenuItem[] = [
    ...(reply.may.includes('edit') ? [{ label: 'Edit', writes: true, onPick: () => start('edit') }] : []),
    ...(reply.may.includes('delete') ? [{ label: 'Delete', writes: true, onPick: () => start('delete') }] : []),
  ]
  return (
    <div ref={line} role="group" aria-label={`${reply.reply_as === 'Answer' ? 'Answer' : 'Reply'} by ${reply.author_name}`} className="group/reply relative flex flex-col gap-0.5">
      <Head comment={reply} people={people} className={items.length ? 'pr-8' : undefined} />
      {form !== 'edit' && <Words comment={reply} />}
      {form === 'edit' ? <Writes><EditComment comment={reply} onEdit={actions.onEdit} findPeople={actions.findPeople} findMentions={actions.findMentions} draft={left}
        onDraft={(draft, changed) => unsent?.keep(reply.row_id, changed ? draft : null)} onDone={() => leave()} onCancel={cancel} /></Writes>
        : form === 'delete' ? <Writes><DeleteForm comment={reply} replies={0} onDelete={() => actions.onDelete(reply)} onDone={() => leave('Deleted.')} onCancel={cancel} /></Writes>
          : items.length > 0 && <div className="absolute -top-1 right-0 bg-surface pointer-fine:opacity-0 pointer-fine:group-focus-within/reply:opacity-100 pointer-fine:group-hover/reply:opacity-100">
            <MenuButton label="More" small align="right" icon={<Ellipsis aria-hidden size={16} />} items={items} /></div>}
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
  edit?: EditDraft
}

type SmallForm = 'reply' | 'ask_again' | 'pass_on' | 'close_unanswered' | 'ticket'
type FormKind = SmallForm | 'edit' | 'delete'
type Actions = Pick<ConversationProps, 'onReply' | 'onPassOn' | 'onClose' | 'onEdit' | 'onDelete' | 'onMakeTicket' | 'findPeople' | 'findMentions'>

/** What the person must be allowed for a form they left to be opened again. */
const NEEDS: Record<FormKind, ConversationComment['may'][number]> = {
  reply: 'reply', ask_again: 'ask_again', pass_on: 'pass_on', close_unanswered: 'close_unanswered', edit: 'edit', delete: 'delete', ticket: 'make_ticket',
}

/** The small form under a comment. What is typed stays until the call goes through or the person cancels. */
function EntryForm({ kind, comment, actions, draft, onDraft, onDone, onCancel }: {
  kind: SmallForm
  draft?: Draft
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
  const [first] = useState(kind === 'ticket' ? comment.content.split(/[.?\n]/)[0]! : '')
  const [text, setText] = useState(draft?.text ?? first)
  const [person, setPerson] = useState<FoundPerson | null>(draft?.person ?? null)
  const keep = useRef(onDraft)
  keep.current = onDraft
  const written = (text.trim() !== '' && text !== first) || person !== null
  useEffect(() => { keep.current({ form: kind, text, person }, written) }, [kind, text, person, written])
  const asker = firstName(comment.author_name)
  // Whether the reply was the answer: somebody else's may have come first.
  const answered = useRef(false)
  const id = comment.row_id
  const content = text.trim()

  const FORMS: Record<SmallForm, { label: string; hint?: string; button: string; send: () => Promise<unknown>; said?: string }> = {
    reply: {
      label: 'Your Reply', button: 'Reply', send: async () => { answered.current = (await actions.onReply(id, { content }))?.reply_as === 'Answer' },
      ...(comment.may.includes('answer') && { hint: `${asker} is told, and marks it as answered once satisfied.` }),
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
      label: 'Why It Is No Longer Needed (Optional)', hint: `${firstName(comment.question?.with.name ?? '')} is told that no answer is needed.`, button: 'No Longer Needed',
      send: () => actions.onClose(id, content), said: 'Nobody is waited for any more.',
    },
    ticket: {
      label: 'Ticket Title', button: 'Make The Ticket', send: () => actions.onMakeTicket(id, content),
      hint: 'The comment’s words go in as the description. The comment then shows the new ticket, and it links back here.',
    },
  }
  const form = FORMS[kind]
  const optional = kind === 'pass_on' || kind === 'close_unanswered'
  async function save() {
    if (!filledIn(box.current) || (!content && !optional)) return
    if (await run(form.send)) onDone(answered.current ? `Sent. ${asker} can now mark it as answered or ask again.` : form.said)
  }
  const field = { value: text, readOnly: busy, required: !optional, autoFocus: kind !== 'pass_on' && !draft }
  return (
    <div ref={box} onKeyDown={keys.onKeyDown} className="flex flex-col gap-2">
      {kind === 'pass_on' && <PersonField label="Who Knows The Answer?" chosen={person} onChoose={setPerson} findPeople={actions.findPeople} disabled={busy} />}
      <Field label={form.label} hint={form.hint}>
        {oneLine
          ? <TextInput {...field} onChange={(event) => setText(event.target.value)} />
          : <MentionArea {...field} onText={setText} findMentions={kind === 'close_unanswered' ? undefined : actions.findMentions} />}
      </Field>
      {refusal && <Notice tone="negative">{refusal}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        <Button {...keys.button} variant="primary" loading={busy} onClick={save}>{form.button}</Button>
        <Button disabled={busy} onClick={onCancel}>Cancel</Button>
        <SendHint oneLine={oneLine} />
      </div>
    </div>
  )
}

/** Asks once before a comment goes. One with replies stays, and says so before anybody presses. */
function DeleteForm({ comment, replies, onDelete, onDone, onCancel }: { comment: ConversationComment; replies: number; onDelete: () => Promise<unknown>; onDone: () => void; onCancel: () => void }) {
  const { busy, refusal, run } = useCall()
  const what = comment.reply_to ? 'reply' : comment.kind.toLowerCase()
  return (
    <div role="group" aria-label={`Delete this ${what}?`} className="flex flex-col gap-2 pt-1">
      <p className="text-sm text-ink">{replies ? `This ${what} has ${replies === 1 ? 'a reply' : `${replies} replies`}, so it can’t be deleted. You can still edit it.`
        : <>Delete this {what}? It can’t be brought back.{comment.files?.length ? ' Its files stay on the record.' : ''}</>}</p>
      {refusal && <Notice tone="negative">{refusal}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        {!replies && <Button variant="danger" autoFocus loading={busy} onClick={async () => { if (await run(onDelete)) onDone() }}>Delete</Button>}
        <Button autoFocus={replies > 0} disabled={busy} onClick={onCancel}>{replies ? 'Close' : 'Cancel'}</Button>
      </div>
    </div>
  )
}

export function ConversationEntry({ comment, replies, people, actions, hidden = false, time, page, draft, onDraft, unsent, onSaid, files, record, repliesBy }: {
  comment: ConversationComment
  /** The record's files, for editing which of them it is about. */
  record?: RecordFiles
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
  const closing = useCall()
  const { question, may } = comment
  // An answer, and what was still missing from it, are the question's own; anything else said is folded.
  const answers = replies.filter((r) => r.reply_as)
  const rest = replies.filter((r) => !r.reply_as)
  // One with an edit not saved yet is not left folded away.
  const [threadOpen, setThreadOpen] = useState(() => rest.some((r) => r.may.includes('edit') && unsent?.of(r.row_id)))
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
  const kept = (next: Draft, written: boolean) => { onDraft?.(next); unsent?.keep(comment.row_id, written ? next : null) }
  const cancel = () => { leave(); setCancelled(true) }
  async function close() {
    onSaid(null)
    if (await closing.run(() => actions.onClose(comment.row_id))) onSaid('Marked as answered.')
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
    ...(may.includes('delete') ? [{ label: 'Delete', writes: true, onPick: () => start('delete') }] : []),
  ]
  // What only looks (Show Replies, Copy Link) works while viewing as someone; the rest explains instead.
  const writes = { [WRITE_ATTRIBUTE]: '' }
  const link = { type: 'button' as const, disabled: closing.busy, className: textButtonClasses() }
  // Under a question that waits for the reader; anywhere else Reply is there when wanted.
  const replyWaits = may.includes('reply') && may.includes('pass_on')
  const links = [
    rest.length > 0 && <button key="replies" {...link} aria-expanded={threadOpen} onClick={() => setThreadOpen(!threadOpen)}>{threadOpen ? 'Hide' : 'Show'} {rest.length} {rest.length === 1 ? 'Reply' : 'Replies'}</button>,
    may.includes('close_unanswered') && <button key="close_unanswered" {...link} {...writes} onClick={() => start('close_unanswered')}>No Longer Needed</button>,
    may.includes('close') && <button key="close" {...link} {...writes} aria-busy={closing.busy || undefined} onClick={close}>Mark As Answered</button>,
    may.includes('ask_again') && <button key="ask_again" {...link} {...writes} onClick={() => start('ask_again')}>Ask Again</button>,
    replyWaits && <button key="reply" {...link} {...writes} onClick={() => start('reply')}>Reply</button>,
  ].filter(Boolean)
  const under = { people, actions, unsent, onSaid }
  const replyFloats = may.includes('reply') && !replyWaits
  return (
    <article data-testid="activity-comment" id={commentAnchor(comment.row_id)} aria-label={`${comment.kind} by ${comment.author_name}`} hidden={hidden}
      className={time && besideTimeClasses(time)}>
      <div className={cx('group/entry relative flex min-w-0 flex-col gap-0.5', KIND_LOOK[comment.kind].frame)}>
        {/* Its first line leaves room for what shows at its end. */}
        <Head comment={comment} people={people} timed={!!time} className={form ? undefined : replyFloats ? 'pointer-fine:pr-22' : 'pointer-fine:pr-8'} />
        {/* Its box takes the place of its words. */}
        {form !== 'edit' && (question ? <div className="text-[13px]"><LongValue className=""><Words comment={comment} /></LongValue></div> : <Words comment={comment} strong={comment.kind === 'Decision'} />)}
        {files && form !== 'edit' && <div className="py-1">{files}</div>}
        {question && <QuestionLines question={question} people={people} />}
        {answers.length > 0 && <Replies replies={answers} {...under} />}
        {comment.became?.map((record) => (
          <p key={record.row_id} className="text-sm text-ink-muted">
            Became <RecordLink table={record.table} rowId={record.row_id} name={record.name} detail={record.row_id} />
            {record.status && <>{' '}<Chip hue={statusHue(record.status) ?? 'grey'}>{record.status}</Chip></>}
          </p>
        ))}
        {threadOpen && rest.length > 0 && <Replies replies={rest} {...under} />}
        {form
          ? <Writes>{form === 'delete' ? <DeleteForm comment={comment} replies={replies.length} onDelete={() => actions.onDelete(comment)} onDone={() => done('Deleted.')} onCancel={cancel} />
            : form === 'edit' ? <EditComment comment={comment} files={record} onEdit={actions.onEdit} findPeople={actions.findPeople} findMentions={actions.findMentions} draft={left?.form === 'edit' ? left.edit : undefined}
              onDraft={(edit, changed) => kept({ form, edit }, changed)} onDone={() => done()} onCancel={cancel} />
              : <EntryForm key={form} kind={form} comment={comment} actions={actions} draft={left?.form === form ? left : undefined} onDraft={kept} onDone={done} onCancel={cancel} />}</Writes>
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
