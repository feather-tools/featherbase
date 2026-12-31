import { useEffect, useRef, useState } from 'react'
import { DropHere, useAttaching, type RecordFiles } from './AttachFiles'
import { WritingBox, type NewComment } from './Composer'
import type { CommentEdit, ConversationComment, ConversationProps } from './Conversation'
import { useCall } from './ConversationParts'
import { Notice } from './Notice'

// #1936: a comment is edited in the box it was written in, with everything it offers. What it is, and what a question
// says of whom and when, can be changed while the server says so; until then only the words and the files.

/** `was`: the comment's own words when writing began. `files`: those it was to be about. */
export interface EditDraft { now: NewComment; was: string; files: string[] }

/** The comment as its box shows it. */
const written = ({ kind, content, question }: ConversationComment): NewComment => ({
  kind, text: content, person: question && { row_id: question.with.row_id, label: question.with.name }, neededBy: question?.needed_by ?? '',
})
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id))

export function EditComment({ comment, files, onEdit, findPeople, findMentions, draft, onDraft, onDone, onCancel }: {
  comment: ConversationComment
  /** The record's files; without them the comment's stay as they are. */
  files?: RecordFiles
  draft?: EditDraft
  onDraft: (draft: EditDraft, changed: boolean) => void
  onDone: () => void
  onCancel: () => void
} & Pick<ConversationProps, 'onEdit' | 'findPeople' | 'findMentions'>) {
  const box = useRef<HTMLDivElement>(null)
  const { busy, refusal, run } = useCall()
  const [began] = useState(() => written(comment))
  const [was] = useState(draft?.was ?? comment.content)
  const [now, setNow] = useState(draft?.now ?? began)
  const attaching = useAttaching(files, true, undefined, draft?.files ?? comment.files ?? [])
  const mayAsk = comment.may.includes('change_kind')
  const { kind, text, person, neededBy } = now
  // Only what was changed is sent, so what someone else changed meanwhile stays.
  const asks = kind === 'Question'
  const edit: CommentEdit = {
    ...(text.trim() !== was && { content: text.trim() }),
    ...(mayAsk && kind !== comment.kind && { kind }),
    ...(mayAsk && asks && person && person.row_id !== comment.question?.with.row_id && { asked_of: person.row_id }),
    ...(mayAsk && asks && neededBy !== (comment.question?.needed_by ?? '') && { needed_by: neededBy || null }),
    ...(files && !same(attaching.ids, (comment.files ?? []).filter((id) => files.files.some((file) => file.row_id === id))) && { files: attaching.ids }),
  }
  const changed = Object.keys(edit).length > 0
  // Somebody answered it, or passed it on, while it was being asked another way.
  const late = !mayAsk && (kind !== comment.kind || person?.row_id !== comment.question?.with.row_id || neededBy !== (comment.question?.needed_by ?? ''))
  const keep = useRef(onDraft)
  keep.current = onDraft
  useEffect(() => { keep.current({ now, was, files: attaching.named }, changed) }, [now, was, attaching.named, changed])
  // The words are gone on with: the caret starts after them, not before.
  useEffect(() => {
    const words = box.current!.querySelector('textarea')!
    words.setSelectionRange(words.value.length, words.value.length)
  }, [])
  return (
    <div ref={box} {...attaching.drop} className="relative">
      {attaching.over && <DropHere />}
      <WritingBox now={now} onChange={setNow} kinds={mayAsk} label={`Your ${comment.reply_to ? 'Reply' : kind}`} autoFocus={!draft} attaching={files && attaching}
        tells={person?.row_id !== comment.question?.with.row_id} findPeople={findPeople} findMentions={findMentions} busy={busy} refusal={refusal} button="Save" verb="save" disabled={late && !changed}
        onSend={async () => { if (!changed || await run(() => onEdit(comment, edit))) onDone() }} onCancel={onCancel}>
        {!busy && late && <Notice tone="caution">Someone has answered this question or passed it on, so only its words and files can still change.</Notice>}
        {!busy && comment.content !== was && edit.content !== undefined && <Notice tone="caution">This {comment.kind.toLowerCase()} was changed after you began. Save puts your words in place of these: “{comment.content}”</Notice>}
      </WritingBox>
      {files && attaching.input}
    </div>
  )
}
