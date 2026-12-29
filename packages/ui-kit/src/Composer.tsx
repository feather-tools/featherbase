import { useEffect, useRef, useState } from 'react'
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

const KINDS: Record<CommentKind, { placeholder: string; button: string }> = {
  Comment: { placeholder: 'Write a comment. Use @ to name someone.', button: 'Post Comment' },
  Question: { placeholder: 'What do you want to know?', button: 'Ask Question' },
  Note: { placeholder: 'A link, a number, an idea worth finding again', button: 'Save Note' },
  Decision: { placeholder: 'What was decided?', button: 'Record Decision' },
}

/** The writing box as it was left, under this name among the record's boxes. */
const NEW = 'new'
interface NewComment { kind: CommentKind; text: string; person: FoundPerson | null; neededBy: string }

type ComposerProps = Pick<ConversationProps, 'onComment' | 'findPeople' | 'findMentions' | 'unsent'> & { onStart: () => void }

export function Composer(props: ComposerProps) {
  /** `back`: as it was left, so nobody's keyboard is taken to it. */
  const [writing, setWriting] = useState<(NewComment & { back?: boolean }) | null>(() => {
    const left = props.unsent?.of<NewComment>(NEW)
    return left ? { ...left, back: true } : null
  })
  const [shut, setShut] = useState(false)
  const open = (kind: CommentKind) => setWriting({ kind, text: '', person: null, neededBy: '' })
  return (
    <section aria-label="Write">
      {writing
        ? <Box {...props} start={writing} focus={!writing.back} onShut={() => { setWriting(null); setShut(true) }} />
        : <Line onOpen={open} focus={shut} />}
    </section>
  )
}

/** Nobody is writing: one line, and a way straight to each kind. */
function Line({ onOpen, focus }: { onOpen: (kind: CommentKind) => void; focus: boolean }) {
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
    </div>
  )
}

function Box({ onComment, findPeople, findMentions, unsent, onStart, start, focus, onShut }: ComposerProps & { start: NewComment; focus: boolean; onShut: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const { busy, refusal, run } = useCall()
  const keys = useSendKeys()
  const [kind, setKind] = useState(start.kind)
  const [text, setText] = useState(start.text)
  const [person, setPerson] = useState(start.person)
  const [neededBy, setNeededBy] = useState(start.neededBy)
  useEffect(() => { unsent?.keep(NEW, text.trim() ? { kind, text, person, neededBy } satisfies NewComment : null) }, [unsent, kind, text, person, neededBy])
  const { placeholder, button } = KINDS[kind]
  const today = timelineDayKey(new Date())
  const passed = neededBy !== '' && neededBy < today

  function shut() {
    // said here too: the person may have left the page while it was on its way
    unsent?.keep(NEW, null)
    onShut()
  }
  async function post() {
    const content = text.trim()
    if (!filledIn(box.current) || !content) return
    onStart()
    const sent = await run(() => onComment({
      kind, content,
      ...(kind === 'Question' && { asked_of: person!.row_id, ...(neededBy && { needed_by: neededBy }) }),
    }))
    if (sent) shut()
  }
  return (
    <div ref={box} onKeyDown={keys.onKeyDown}
      className={cx('rounded-control border border-border-control bg-surface transition-colors motion-reduce:transition-none', KIND_LOOK[kind].box)}>
      <KindTabs value={kind} onChange={setKind} disabled={busy} />
      <div className="flex flex-col gap-2 px-3.5 pt-1 pb-2.5">
        <MentionArea bare autoFocus={focus} className={kind === 'Decision' ? 'font-medium' : undefined} aria-label={placeholder} placeholder={placeholder} required readOnly={busy}
          data-testid="comment-input" value={text} onText={setText} findMentions={findMentions} />
        {kind === 'Question' && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
              <span>For</span>
              <PersonField inSentence label="Who Is It For?" chosen={person} findPeople={findPeople} disabled={busy}
                onChoose={(next) => { setPerson(next); if (next) box.current!.querySelector<HTMLInputElement>('[type=date]')!.focus() }} />
              <span>needed by</span>
              <span className="w-40"><TextInput type="date" min={today} aria-label="Needed By (Optional)" aria-invalid={passed || undefined} disabled={busy} value={neededBy} onChange={(event) => setNeededBy(event.target.value)} /></span>
              <span className="text-xs text-ink-subtle">optional</span>
            </div>
            <p aria-live="polite" className={cx('text-xs', passed ? 'text-negative' : 'text-ink-muted')}>
              {passed ? 'That day has passed. Choose today or a later day.' : <>{person ? firstName(person.label) : 'Whoever you choose'} is told now.{neededBy && ` If nobody has answered by ${fmtShortDay(new Date(`${neededBy}T00:00:00`))}, both of you get a reminder.`}</>}
            </p>
          </>
        )}
        {refusal && <Notice tone="negative">{refusal}</Notice>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <SendHint />
          <Button variant="quiet" disabled={busy} onClick={shut}>Cancel</Button>
          <Button {...keys.button} variant="primary" loading={busy} data-testid="comment-submit" onClick={post}>{button}</Button>
        </div>
      </div>
    </div>
  )
}
