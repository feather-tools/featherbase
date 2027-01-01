import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AttachButton, AttachedFiles, type Attaching } from './AttachFiles'
import { Button } from './Button'
import { KIND_LOOK } from './CommentKind'
import type { CommentKind, ConversationProps } from './Conversation'
import { MentionArea, PersonField, SendHint, filledIn, firstName, useCall, useSendKeys, type FoundPerson } from './ConversationParts'
import { cx } from './cx'
import { TextInput } from './Field'
import { fmtShortDay, timelineDayKey } from './format'
import { KindTabs } from './KindTabs'
import { Notice } from './Notice'

// The box a new comment is written in, at the newest end of a record's comments and history (Conversation.tsx). One line
// until somebody writes; then it looks like the comment it will be (#1827).

export const KINDS: Record<CommentKind, { placeholder: string; button: string }> = {
  Comment: { placeholder: 'Write a comment. Use @ to name someone.', button: 'Post Comment' },
  Question: { placeholder: 'What do you want to know?', button: 'Ask Question' },
  Note: { placeholder: 'A link, a number, an idea worth finding again', button: 'Save Note' },
  Decision: { placeholder: 'What was decided?', button: 'Record Decision' },
}

/** The writing box as it was left, under this name among the record's boxes. */
const NEW = 'new'
export interface NewComment { kind: CommentKind; text: string; person: FoundPerson | null; neededBy: string }

type ComposerProps = Pick<ConversationProps, 'onComment' | 'findPeople' | 'findMentions' | 'unsent'> & { onStart: () => void; attaching: Attaching }

export function Composer(props: ComposerProps) {
  /** `back`: as it was left, so nobody's keyboard is taken to it. */
  const [writing, setWriting] = useState<(NewComment & { back?: boolean }) | null>(() => {
    const left = props.unsent?.of<NewComment>(NEW)
    return left ? { ...left, back: true } : props.attaching.ids.length ? { kind: 'Comment', text: '', person: null, neededBy: '', back: true } : null
  })
  const [shut, setShut] = useState(false)
  const open = (kind: CommentKind) => setWriting({ kind, text: '', person: null, neededBy: '' })
  // A file just added opens the box, to say something about it.
  const adding = props.attaching.ids.length > 0 || props.attaching.uploading > 0
  useEffect(() => { if (adding) setWriting((was) => was ?? { kind: 'Comment', text: '', person: null, neededBy: '' }) }, [adding])
  return (
    <section aria-label="Write">
      {writing
        ? <Box {...props} start={writing} focus={!writing.back} onShut={() => { setWriting(null); setShut(true) }} />
        : <Line onOpen={open} focus={shut} onAttach={props.attaching.may ? props.attaching.pick : undefined} />}
    </section>
  )
}

/** Nobody is writing: one line, and a way straight to each kind. */
function Line({ onOpen, focus, onAttach }: { onOpen: (kind: CommentKind) => void; focus: boolean; onAttach?: () => void }) {
  const press = 'rounded-control text-control focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus pointer-coarse:min-h-control'
  return (
    <div className="flex flex-wrap items-center gap-x-1 rounded-control border border-border-control bg-surface pr-1.5 hover:border-ink-muted">
      <button type="button" autoFocus={focus} onClick={() => onOpen('Comment')} className={cx(press, 'min-h-control min-w-40 flex-1 cursor-text px-3.5 text-left text-ink-subtle')}>Write a comment</button>
      <div role="group" aria-label="Kind" className="flex">
        {(['Question', 'Note', 'Decision'] as const).map((kind) => {
          const { Icon, ink } = KIND_LOOK[kind]
          return (
            <button key={kind} type="button" onClick={() => onOpen(kind)} className={cx(press, 'inline-flex min-h-8 items-center gap-1.5 px-2.5 text-[13px] font-medium text-ink hover:bg-fill')}>
              <Icon aria-hidden size={15} className={ink} />{kind}
            </button>
          )
        })}
      </div>
      {onAttach && <AttachButton small onPress={onAttach} />}
    </div>
  )
}

function Box({ onComment, findPeople, findMentions, unsent, onStart, attaching, start, focus, onShut }: ComposerProps & { start: NewComment; focus: boolean; onShut: () => void }) {
  const [now, setNow] = useState(start)
  const { kind, text, person, neededBy } = now
  const { busy, refusal, run } = useCall()
  useEffect(() => { unsent?.keep(NEW, text.trim() ? now : null) }, [unsent, now]) // eslint-disable-line react-hooks/exhaustive-deps -- `text` is part of `now`
  const { placeholder, button } = KINDS[kind]

  function shut() {
    // said here too: the person may have left the page while it was on its way
    unsent?.keep(NEW, null)
    attaching.clear()
    onShut()
  }
  // Files need no words: they are on the record, and its history says who put them there.
  const alone = attaching.ids.length > 0 && kind === 'Comment' && !text.trim()
  async function post() {
    if (alone) return shut()
    onStart()
    const sent = await run(() => onComment({
      kind, content: text.trim(), ...(attaching.ids.length && { files: attaching.ids }),
      ...(kind === 'Question' && { asked_of: person!.row_id, ...(neededBy && { needed_by: neededBy }) }),
    }))
    if (sent) shut()
  }
  return <WritingBox now={now} onChange={setNow} kinds label={placeholder} placeholder={placeholder} autoFocus={focus} attaching={attaching} alone={alone}
    findPeople={findPeople} findMentions={findMentions} busy={busy} refusal={refusal} button={alone ? 'Done' : button} verb={alone ? 'close' : 'send'} onSend={post} onCancel={shut} />
}

/** The box itself, the same for a new comment and for one being edited (#1936): its kind, its words, whom a question is
 *  for and by when, and its files. */
export function WritingBox({ now, onChange, kinds, label, placeholder, autoFocus, attaching, alone = false, tells = true, findPeople, findMentions, busy, refusal, button, verb, disabled, onSend, onCancel, children }: {
  now: NewComment
  onChange: (next: NewComment) => void
  /** Whether what it is can be chosen: its kind, and what a question says of whom and when. */
  kinds: boolean
  label: string
  placeholder?: string
  autoFocus: boolean
  /** Absent where files are not shown. */
  attaching?: Attaching
  /** Only files, with no words: nothing is sent. */
  alone?: boolean
  /** Whether sending it tells the person a question is for: not the one who was told already. */
  tells?: boolean
  busy: boolean
  refusal: string | null
  button: string
  verb: 'send' | 'save' | 'close'
  disabled?: boolean
  /** Everything it asks for is filled in. */
  onSend: () => void
  onCancel: () => void
  children?: ReactNode
} & Pick<ConversationProps, 'findPeople' | 'findMentions'>) {
  const box = useRef<HTMLDivElement>(null)
  const keys = useSendKeys()
  const { kind, text, person, neededBy } = now
  const [first] = useState(neededBy)
  const today = timelineDayKey(new Date())
  // The day a question had already may have passed; only a new one is refused.
  const passed = neededBy !== '' && neededBy !== first && neededBy < today
  function send() {
    if (alone || (filledIn(box.current) && text.trim())) onSend()
  }
  return (
    <div ref={box} onKeyDown={keys.onKeyDown} onPaste={attaching?.paste}
      className={cx('rounded-control border border-border-control bg-surface transition-colors motion-reduce:transition-none', KIND_LOOK[kind].box)}>
      {kinds && <KindTabs value={kind} onChange={(next) => onChange({ ...now, kind: next })} disabled={busy} />}
      <div className={cx('flex flex-col gap-2 px-3.5 pb-2.5', kinds ? 'pt-1' : 'pt-2')}>
        <MentionArea bare autoFocus={autoFocus} className={kind === 'Decision' ? 'font-medium' : undefined} aria-label={label} placeholder={placeholder} required={!alone} readOnly={busy}
          data-testid="comment-input" value={text} onText={(next) => onChange({ ...now, text: next })} findMentions={findMentions} />
        {kinds && kind === 'Question' && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
              <span>For</span>
              <PersonField inSentence label="Who Is It For?" chosen={person} findPeople={findPeople} disabled={busy}
                onChoose={(next) => { onChange({ ...now, person: next }); if (next) box.current!.querySelector<HTMLInputElement>('[type=date]')!.focus() }} />
              <span>needed by</span>
              <span className="w-40"><TextInput type="date" min={first && first < today ? first : today} aria-label="Needed By (Optional)" aria-invalid={passed || undefined} disabled={busy} value={neededBy} onChange={(event) => onChange({ ...now, neededBy: event.target.value })} /></span>
              <span className="text-xs text-ink-subtle">optional</span>
            </div>
            <p aria-live="polite" className={cx('text-xs', passed ? 'text-negative' : 'text-ink-muted')}>
              {passed ? 'That day has passed. Choose today or a later day.' : <>{tells && `${person ? firstName(person.label) : 'Whoever you choose'} is told now.`}{neededBy >= today && ` If nobody has answered by ${fmtShortDay(new Date(`${neededBy}T00:00:00`))}, both of you get a reminder.`}</>}
            </p>
          </>
        )}
        {attaching && <AttachedFiles attaching={attaching} alone={alone} />}
        {children}
        {attaching?.stays && attaching.problem && <Notice tone="negative">{attaching.problem}</Notice>}
        {refusal && <Notice tone="negative">{refusal}</Notice>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {attaching?.may && <span className="mr-auto -ml-2"><AttachButton onPress={attaching.pick} disabled={busy} /></span>}
          <SendHint verb={verb} />
          {!alone && <Button variant="quiet" disabled={busy} onClick={onCancel}>Cancel</Button>}
          <Button {...keys.button} variant="primary" loading={busy} disabled={disabled || (attaching?.uploading ?? 0) > 0} data-testid="comment-submit" onClick={send}>{button}</Button>
        </div>
      </div>
    </div>
  )
}
