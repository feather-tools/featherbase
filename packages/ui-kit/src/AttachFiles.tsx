import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react'
import { textButtonClasses } from './Button'
import type { ConversationChange } from './Conversation'
import { FileLink, type RecordFile } from './Files'
import { LoaderCircle, Paperclip, X } from './icons'
import type { UnsentWords } from './unsent-words'

// #1896: files where people talk about a record (Conversation.tsx). A file dropped, pasted or picked goes on the record at
// once, as from its Attachments panel; the comment being written then says that it is about them. Left without a comment,
// they stay on the record and are entries of its history.

/** The record's files, and what this person may do with them. Without `attach` they may not add one. */
export interface RecordFiles {
  files: RecordFile[]
  open: (file: RecordFile) => Promise<unknown>
  attach?: (file: File) => Promise<{ row_id: string }>
  remove?: (file: RecordFile) => Promise<unknown>
}

/** What is kept of them among the words not sent yet. */
const KEPT = 'new-files'
/** Files put on by one person within this long are one entry of the history. */
const TOGETHER = 5 * 60_000
const carriesFiles = (e: DragEvent) => [...e.dataTransfer.types].includes('Files')

/** The files the next comment is about: those just added and not yet commented on. `written`: those of a comment being
 *  edited, which has them already; one left out of it stays on the record. */
export function useAttaching(on: RecordFiles | undefined, mayComment: boolean, unsent: UnsentWords | undefined, written?: string[]) {
  const [ids, setIds] = useState<string[]>(() => written ?? unsent?.of<{ ids: string[] }>(KEPT)?.ids ?? [])
  const [uploading, setUploading] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  /** Which comment files are being added for. One that arrives after its comment was sent or cancelled is the history's. */
  const round = useRef(0)
  useEffect(() => { if (!written) unsent?.keep(KEPT, ids.length ? { ids } : null) }, [unsent, ids]) // eslint-disable-line react-hooks/exhaustive-deps -- a box is for a new comment or for one written, for its life
  // Whether this person may comment can be known later than what they had put on: until then the files are only kept.
  const held = mayComment ? (on?.files ?? []).filter((file) => ids.includes(file.row_id)) : []
  const run = async (work: Promise<unknown>) => { setProblem(null); try { await work } catch (err) { setProblem((err as Error).message) } }

  async function add(files: File[]) {
    const { attach } = on!
    if (!attach || !files.length) return
    const mine = round.current
    setProblem(null)
    setUploading((n) => n + files.length)
    // One after another: they are in the history in the order they were given, and one refused doesn't stop the rest.
    for (const file of files) {
      try {
        const { row_id } = await attach(file)
        if (mayComment && mine === round.current) setIds((was) => [...was, row_id])
      } catch (err) { setProblem(`${file.name}: ${(err as Error).message}`) }
      if (mine === round.current) setUploading((n) => n - 1)
    }
  }
  return {
    ids: held.map((file) => file.row_id), held, uploading, stays: Boolean(written), named: ids, problem, may: Boolean(on?.attach), add,
    open: (file: RecordFile) => void run(on!.open(file)),
    /** Out of the comment, and off the record where this person may remove it. */
    letGo(file: RecordFile) {
      setIds((was) => was.filter((id) => id !== file.row_id))
      if (!written && file.may_remove && on?.remove) void run(on.remove(file))
    },
    clear() { round.current++; setIds([]); setUploading(0) },
    pick: () => picker.current?.click(),
    over,
    /** For the part of the page that takes a dropped file. */
    drop: on?.attach ? {
      // A box inside this one that takes the file itself has said so already.
      onDragOver: (e: DragEvent) => { if (e.defaultPrevented) setOver(false); else if (carriesFiles(e)) { e.preventDefault(); setOver(true) } },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) },
      onDrop: (e: DragEvent) => { setOver(false); if (e.defaultPrevented || !carriesFiles(e)) return; e.preventDefault(); void add([...e.dataTransfer.files]) },
    } : {},
    /** A picture on the clipboard. Cells copied from a sheet are words and a picture of them: the words are meant. */
    paste(e: ClipboardEvent) {
      const files = [...e.clipboardData.files]
      if (!on?.attach || !files.length || e.clipboardData.types.includes('text/plain')) return
      e.preventDefault()
      void add(files)
    },
    input: on?.attach && <input ref={picker} type="file" multiple hidden data-testid="comment-file-input" aria-label="Files to attach"
      onChange={(e) => { const files = [...e.target.files!]; e.target.value = ''; void add(files) }} />,
  }
}
export type Attaching = ReturnType<typeof useAttaching>

/** Files as small chips in a line. `onRemove`: with a × on each. */
export function FileChips({ files, onOpen, onRemove }: { files: RecordFile[]; onOpen: (file: RecordFile) => void; onRemove?: (file: RecordFile) => void }) {
  return (
    <span className="flex min-w-0 flex-wrap gap-1.5" data-testid="file-chips">
      {files.map((file) => (
        <span key={file.row_id} className="inline-flex max-w-full items-center rounded-control bg-fill text-[13px]">
          <FileLink file={file} onOpen={onOpen} className="flex min-h-8 min-w-0 items-center gap-1.5 rounded-control px-2 py-0.5 text-ink hover:text-action focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:min-h-control" />
          {onRemove && <button type="button" aria-label={file.may_remove ? `Remove ${file.file_name}` : `Leave ${file.file_name} out of this comment`} title={file.may_remove ? 'Remove' : 'Leave out of this comment'}
            onClick={() => onRemove(file)} className={textButtonClasses({ quiet: true, className: 'px-1.5' })}><X aria-hidden size={14} /></button>}
        </span>
      ))}
    </span>
  )
}

/** The files the comment being written is about, and those still on their way. */
export function AttachedFiles({ attaching: { held, uploading, open, letGo, stays }, alone }: { attaching: Attaching; /** Nothing is written beside them. */ alone: boolean }) {
  if (!held.length && !uploading) return null
  return (
    <div className="flex flex-col gap-1.5">
      <FileChips files={stays ? held.map((file) => ({ ...file, may_remove: false })) : held} onOpen={open} onRemove={letGo} />
      <p role="status" className="flex items-center gap-1.5 text-xs text-ink-muted">
        {uploading > 0 ? <><LoaderCircle aria-hidden size={14} className="animate-spin motion-reduce:animate-none" />Uploading {uploading === 1 ? 'a file' : `${uploading} files`}…</>
          : alone && <>On the record now. Write about {held.length === 1 ? 'it' : 'them'}, or leave it at that.</>}
      </p>
    </div>
  )
}

export function AttachButton({ onPress, small = false, disabled }: { onPress: () => void; small?: boolean; disabled?: boolean }) {
  return (
    <button type="button" aria-label="Attach Files" title="Attach files. You can also drop or paste them here." disabled={disabled} onClick={onPress} data-testid="comment-attach"
      className={textButtonClasses({ quiet: true, className: 'min-h-8 gap-1.5 text-[13px]' })}><Paperclip aria-hidden size={15} />{!small && 'Attach'}</button>
  )
}

/** What is said over the part of the page a file is held above. */
export const DropHere = (): ReactNode => (
  <div aria-hidden className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-control border border-dashed border-action bg-action-tint/85 text-sm font-medium text-action" data-testid="drop-here">
    Drop to attach to this record
  </div>
)

/** The files no comment is about, as entries of the history: what one person put on together is one. */
export function filesAsChanges(files: RecordFile[], onOpen: (file: RecordFile) => void): ConversationChange[] {
  const together: RecordFile[][] = []
  for (const file of files) {
    const last = together.at(-1), before = last?.at(-1)
    if (before && before.created_by === file.created_by && Date.parse(file.created_at!) - Date.parse(before.created_at!) < TOGETHER) last!.push(file)
    else together.push([file])
  }
  return together.map((group) => ({
    key: `file-${group[0]!.row_id}`, by: { row_id: group[0]!.created_by!, name: group[0]!.author_name! }, at: group[0]!.created_at!,
    files: true, did: group.length === 1 ? 'attached a file' : `attached ${group.length} files`, details: <FileChips files={group} onOpen={onOpen} />,
  }))
}
