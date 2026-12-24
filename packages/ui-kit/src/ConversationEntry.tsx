import { useEffect, useRef, useState } from 'react'
import { Button } from './Button'
import { cardClasses } from './Card'
import { Chip, statusHue, type ChipHue } from './Chip'
import type { ConversationComment, ConversationPeople, ConversationPerson, ConversationProps } from './Conversation'
import { MenuButton, MentionArea, PersonField, SendHint, filledIn, firstName, useCall, useSendKeys, type FoundPerson, type MenuItem } from './ConversationParts'
import { cx } from './cx'
import { Field, TextInput } from './Field'
import { fmtDate, fmtInstant, fmtShortDay, fmtTimeOfDay } from './format'
import { WRITE_ATTRIBUTE, Writes } from './LookOnly'
import { Notice } from './Notice'
import { ActingBy, PersonLabel } from './PersonLabel'
import { RecordLink } from './RecordLink'
import { Segmented } from './Segmented'
import { StatusPill } from './StatusPill'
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

const KIND_HUE: Partial<Record<ConversationComment['kind'], ChipHue>> = { Question: 'violet', Note: 'teal', Decision: 'blue' }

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
    <span className="text-sm">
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
    <p data-testid="comment-content" className={cx('text-sm whitespace-pre-wrap wrap-anywhere text-ink', strong && 'font-semibold')}>
      {text.split(/(https?:\/\/[^\s]*[^\s.,;:!?)\]'"])/).map((part, i) => i % 2
        ? <a key={i} href={part} target="_blank" rel="noreferrer" className="rounded-control text-action underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus">{part}</a>
        : <Named key={i} text={part} mentions={mentions} />)}
    </p>
  )
}

function Head({ comment, people, timed = false }: { comment: ConversationComment; people: ConversationPeople; timed?: boolean }) {
  const hue = KIND_HUE[comment.kind]
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      {hue && <Chip hue={hue}>{comment.kind}</Chip>}
      {comment.reply_as === 'Answer' && <Chip hue="green">Answer</Chip>}
      {comment.reply_as === 'Ask Again' && <Chip hue="violet">Asked Again</Chip>}
      <span data-testid="comment-author"><Who person={{ row_id: comment.created_by, name: comment.author_name }} people={people} acting={comment.acting} /></span>
      {!timed && <When at={comment.created_at} withDay />}
    </div>
  )
}

function Replies({ replies, people }: { replies: ConversationComment[]; people: ConversationPeople }) {
  return (
    <div className="flex flex-col gap-3 pt-2 pl-6">
      {replies.map((reply) => (
        <div key={reply.row_id} className="flex flex-col gap-2"><Head comment={reply} people={people} /><Words comment={reply} /></div>
      ))}
    </div>
  )
}

type Question = NonNullable<ConversationComment['question']>

export function QuestionState({ question }: { question: Question }) {
  if (question.state === 'Closed') return <StatusPill tone="missing">{question.no_longer_needed ? 'Closed without an answer' : 'Closed'}</StatusPill>
  if (question.state === 'Answered') return <StatusPill tone="positive">Answered</StatusPill>
  return question.overdue ? <StatusPill tone="negative">Overdue</StatusPill> : <StatusPill tone="caution">Waiting for an answer</StatusPill>
}

function QuestionLine({ question, people }: { question: Question; people: ConversationPeople }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-ink-muted">
        <QuestionState question={question} />
        For <Who person={question.with} people={people} />
        {question.needed_by && <span>· needed by {fmtDate(question.needed_by)}</span>}
      </div>
      {question.passes.map((pass) => (
        <p key={pass.at} className="text-xs text-ink-muted">
          <PersonLink person={pass.from} people={people} /> passed it on to <PersonLink person={pass.to} people={people} />, <When at={pass.at} withDay />
          {pass.words && <>: “{pass.words}”</>}
        </p>
      ))}
      {question.no_longer_needed?.words && <p className="text-sm whitespace-pre-wrap wrap-anywhere text-ink-muted">No longer needed: “{question.no_longer_needed.words}”</p>}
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
function EntryForm({ kind, comment, actions, draft, onDraft, onDone, onCancel }: {
  kind: FormKind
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
  const [was] = useState(draft?.was ?? comment.content)
  const [first] = useState(kind === 'edit' ? was : kind === 'ticket' ? was.split(/[.?\n]/)[0]! : '')
  const [text, setText] = useState(draft?.text ?? first)
  const [person, setPerson] = useState<FoundPerson | null>(draft?.person ?? null)
  const [newKind, setNewKind] = useState(draft?.newKind ?? comment.kind as Changeable)
  const keep = useRef(onDraft)
  keep.current = onDraft
  const written = (text.trim() !== '' && text !== first) || person !== null || (kind === 'change_kind' && newKind !== comment.kind)
  useEffect(() => { keep.current({ form: kind, text, person, newKind, was }, written) }, [kind, text, person, newKind, was, written])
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
    <div ref={box} onKeyDown={keys.onKeyDown} className="flex flex-col gap-2">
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

export function ConversationEntry({ comment, replies, people, actions, hidden = false, time, page, draft, onDraft, unsent, onSaid }: {
  comment: ConversationComment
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

  const start = (kind: FormKind) => { onSaid(null); setForm(kind) }
  const leave = () => { setForm(null); onDraft?.(null); unsent?.keep(comment.row_id, null) }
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
    ...(may.includes('make_ticket') ? [{ label: 'Turn Into A Ticket', writes: true, onPick: () => start('ticket') }] : []),
    { label: 'Copy Link', onPick: copyLink },
    ...(may.includes('edit') ? [{ label: 'Edit', writes: true, onPick: () => start('edit') }] : []),
    ...(may.includes('edit') && comment.kind !== 'Question' ? [{ label: 'Change Its Kind', writes: true, onPick: () => start('change_kind') }] : []),
  ]
  // What only looks (Show Replies, Copy Link) works while viewing as someone; the rest explains instead.
  const writes = { [WRITE_ATTRIBUTE]: '' }
  // A quiet button's words, not its unseen edge, line up with the text above.
  const quiet = { variant: 'quiet' as const, className: 'first:-ml-3', disabled: closing.busy }
  return (
    <article data-testid="activity-comment" id={commentAnchor(comment.row_id)} aria-label={`${comment.kind} by ${comment.author_name}`} hidden={hidden}
      className={time && besideTimeClasses(time)}>
      <div className={cx('flex min-w-0 flex-col gap-2', comment.kind === 'Comment' ? 'px-4 py-1' : cardClasses('px-4 py-3.5'))}>
      <Head comment={comment} people={people} timed={!!time} />
      <Words comment={comment} strong={comment.kind === 'Question' || comment.kind === 'Decision'} />
      {question && <QuestionLine question={question} people={people} />}
      {answers.length > 0 && <Replies replies={answers} people={people} />}
      {comment.became?.map((record) => (
        <p key={record.row_id} className="text-sm text-ink-muted">
          Became <RecordLink table={record.table} rowId={record.row_id} name={record.name} detail={record.row_id} />
          {record.status && <>{' '}<Chip hue={statusHue(record.status) ?? 'grey'}>{record.status}</Chip></>}
        </p>
      ))}
      {threadOpen && rest.length > 0 && <Replies replies={rest} people={people} />}
      {form
        ? <Writes><EntryForm key={form} kind={form} comment={comment} actions={actions} draft={left?.form === form ? left : undefined}
          onDraft={(next, written) => { onDraft?.(next); unsent?.keep(comment.row_id, written ? next : null) }} onDone={done} onCancel={leave} /></Writes>
        : (
          <div className="flex flex-wrap items-center gap-1">
            {rest.length > 0 && (
              <Button {...quiet} onClick={() => setThreadOpen(!threadOpen)}>
                {threadOpen ? 'Hide' : 'Show'} {rest.length} {rest.length === 1 ? 'Reply' : 'Replies'}
              </Button>
            )}
            {may.includes('close_unanswered') && <Button {...writes} disabled={closing.busy} onClick={() => start('close_unanswered')}>Close Question</Button>}
            {may.includes('close') && <Button {...writes} variant="primary" loading={closing.busy} onClick={close}>Close Question</Button>}
            {may.includes('ask_again') && <Button {...writes} disabled={closing.busy} onClick={() => start('ask_again')}>Ask Again</Button>}
            {question?.state === 'Answered' && !may.includes('close') && !may.includes('ask_again') && (
              <span className="text-xs text-ink-muted">Waiting for {firstName(comment.author_name)} to close it</span>
            )}
            {/* Only the person it is with may pass it on, so for them replying, which answers it, is the main thing to do. */}
            {may.includes('reply') && <Button {...writes} {...quiet} {...(may.includes('pass_on') && { variant: 'primary', className: undefined })} onClick={() => start('reply')}>Reply</Button>}
            {may.includes('pass_on') && <Button {...writes} disabled={closing.busy} onClick={() => start('pass_on')}>Pass On</Button>}
            <MenuButton label="More" variant="quiet" className="first:-ml-3" items={more} busy={closing.busy} />
          </div>
        )}
      {!form && closing.refusal && <Notice tone="negative">{closing.refusal}</Notice>}
      </div>
      {time && <When at={comment.created_at} />}
    </article>
  )
}
