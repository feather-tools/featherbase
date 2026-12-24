import { useEffect, useRef, useState } from 'react'
import { Button } from './Button'
import { cardClasses } from './Card'
import type { CommentKind, ConversationProps } from './Conversation'
import { MentionArea, PersonField, SendHint, filledIn, useCall, useSendKeys, type FoundPerson } from './ConversationParts'
import { Field, TextInput } from './Field'
import { Notice } from './Notice'
import { Segmented } from './Segmented'

// The box a new comment is written in, at the newest end of a record's comments and history (Conversation.tsx).

const KINDS: Record<CommentKind, { placeholder: string; button: string }> = {
  Comment: { placeholder: 'Write a comment. Use @ to name someone.', button: 'Comment' },
  Question: { placeholder: 'What do you want to know?', button: 'Ask' },
  Note: { placeholder: 'A link, a number, an idea worth finding again', button: 'Keep Note' },
  Decision: { placeholder: 'What was decided?', button: 'Record Decision' },
}

/** The writing box as it was left, under this name among the record's boxes. */
const NEW = 'new'
interface NewComment { kind: CommentKind; text: string; person: FoundPerson | null; neededBy: string }

export function Composer({ onComment, findPeople, findMentions, unsent, onStart, onPosted }: Pick<ConversationProps, 'onComment' | 'findPeople' | 'findMentions' | 'unsent'> & { onStart: () => void; onPosted: () => void }) {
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
