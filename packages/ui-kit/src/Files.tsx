// FILE-002: the files on a record, the same in the Admin and on any app's page (#1657). Everyone who can open the
// record sees them; the server says who may add and which ones this person may remove. It reads and writes through the
// page's PlatformCalls (platform.ts).
import { useRef, useState, type MouseEvent } from 'react'
import { iconButtonClasses, touchLinkClasses, touchRowClasses } from './Button'
import { cardClasses } from './Card'
import { FileText } from './icons'
import { Writes } from './LookOnly'
import { rowCapabilitiesPath } from './Tags'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { saveFile } from './save-file'

/** Where one record's files are read. */
export const filesPath = (table: string, row: string) => `/api/files/${encodeURIComponent(table)}/${encodeURIComponent(row)}`

export interface RecordFile {
  row_id: string
  file_name: string
  file_url: string
  is_private?: boolean
  /** FILE-004: a small inline picture for an uploaded image, else null. */
  thumbnail_url: string | null
  may_remove: boolean
  /** Whether a browser shows it; any other kind is saved. */
  shown_in_place: boolean
  /** Who put it on the record, and when, in the record's history. */
  created_by?: string
  author_name?: string
  created_at?: string
}

/** What a person does with one record's files. Each place showing them draws a change. A refusal is thrown in words to show. */
export function useFileCalls(table: string, row: string) {
  const calls = usePlatform(), changed = usePlatformChange()
  // The record's own files path is the topic.
  const path = filesPath(table, row)
  async function change<T>(work: () => Promise<T>, failed: string): Promise<T> {
    let done: T
    try {
      done = await work()
    } catch (err) {
      // A refusal says why in the platform's words; anything else was not answered.
      if (!(err as { status?: number }).status) throw new Error(failed)
      // Read again after a refusal too: the file may be gone already.
      await changed(path)
      throw err
    }
    await changed(path)
    return done
  }
  return {
    attach: (file: File) => change(() => calls.upload<{ row_id: string }>({ file, table, row }), 'Upload failed'),
    remove: (file: RecordFile) => change(() => calls.delete(`/api/table/File/${encodeURIComponent(file.row_id)}`), 'Delete failed'),
    // #1704: read through the page's calls, so as the account the page is using: the address alone goes with the
    // browser's cookie, which may be another account's.
    async open(file: RecordFile) {
      // Opened with the press itself: a browser blocks a tab opened later.
      const tab = file.shown_in_place ? window.open('', '_blank') : null
      if (tab) tab.opener = null
      try {
        const { blob, name, inPlace } = await calls.download(file.file_url)
        // The address is kept as long as the page: the tab may be reloaded, or its file saved from it.
        if (tab && inPlace) { tab.location.href = URL.createObjectURL(blob); return }
        saveFile(blob, name ?? file.file_name)
      } catch (err) {
        tab?.close()
        throw (err as { status?: number }).status ? err : new Error('The file could not be opened')
      }
      tab?.close()
    },
  }
}

/** A file by its name and small picture; a press opens it. */
export function FileLink({ file, onOpen, className }: { file: RecordFile; onOpen: (file: RecordFile) => void; className?: string }) {
  return (
    // #173: no credential in the address: copied, or opened the browser's own way, it goes with the sign-in
    // cookie. The server asks each time whether this person can open the record.
    <a
      href={file.file_url}
      onClick={(event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        onOpen(file)
      }}
      target="_blank"
      rel="noreferrer"
      className={className ?? touchRowClasses('flex min-w-0 items-center gap-2 text-action hover:underline')}
    >
      {file.thumbnail_url
        ? <img src={file.thumbnail_url} alt="" data-testid="attachment-thumb" className="h-8 w-8 shrink-0 rounded border border-border object-cover" />
        : className !== undefined && <FileText aria-hidden size={15} className="shrink-0 text-ink-subtle" />}
      <span className={className === undefined ? 'min-w-0' : 'min-w-0 truncate'}>{file.file_name}</span>
    </a>
  )
}

/** One record's files: open one, attach one (private: it opens only for someone who can open the record), remove one
 *  with its ×. `readOnly`: the Table does not offer files (a setting of the Table, not of the person); a record with
 *  none then shows nothing, nor does it to someone who may not attach one. While there is none it is one line. */
export function Files({ table, row, readOnly = false }: { table: string; row: string; readOnly?: boolean }) {
  const does = useFileCalls(table, row)
  const files = usePlatformRead<{ files: RecordFile[] }>(filesPath(table, row))
  const may = usePlatformRead<{ upload?: boolean }>(readOnly ? null : rowCapabilitiesPath(table, row))
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function run(work: Promise<unknown>) {
    setError(null)
    try { await work } catch (err) { setError((err as Error).message) }
  }
  async function remove(file: RecordFile) {
    setRemoving(file.row_id)
    await run(does.remove(file))
    setRemoving(null)
  }
  async function attach(file: File) {
    setBusy(true)
    await run(does.attach(file))
    setBusy(false)
    // the same file can be picked again
    if (input.current) input.current.value = ''
  }

  const listed = files.data?.files, some = Boolean(listed?.length || files.error || error)
  if (!some && (readOnly || may.data?.upload !== true)) return null

  return (
    <div className={cardClasses(`min-w-0 px-4 [overflow-wrap:anywhere] ${some ? 'py-4' : 'py-2'}`)} data-testid="attachments-panel">
      <div className={`flex items-center justify-between ${some ? 'mb-2' : ''}`}>
        <span className="text-xs font-semibold text-ink-subtle">
          Attachments
        </span>
        {/* Only what changes something is in Writes: a file still opens while View as only looks. */}
        {!readOnly && may.data?.upload === true && <Writes>
          <button
            onClick={() => input.current?.click()}
            disabled={busy}
            data-testid="attach-file"
            className={touchLinkClasses('text-xs font-medium text-action hover:underline disabled:opacity-40')}
          >
            {busy ? 'Uploading…' : '+ Attach'}
          </button>
          <input
            ref={input}
            type="file"
            className="hidden"
            data-testid="attach-file-input"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void attach(file)
            }}
          />
        </Writes>}
      </div>
      {files.error && <p role="alert" className="text-sm text-negative">Attachments could not be read.</p>}
      {error && (
        <p className="mb-2 text-xs text-negative" data-testid="attach-error">
          {error}
        </p>
      )}
      {Boolean(listed?.length) && <ul className="space-y-1">
        {listed!.map((file) => (
          <li
            key={file.row_id}
            className="flex items-center justify-between gap-2 text-sm"
            data-testid="attachment-row"
          >
            <FileLink file={file} onOpen={(it) => void run(does.open(it))} />
            {!readOnly && file.may_remove && <Writes>
              <button
                aria-label={`Remove ${file.file_name}`}
                onClick={() => void remove(file)}
                disabled={removing !== null}
                data-testid="attachment-delete"
                className={iconButtonClasses('hover:text-negative')}
              >×</button>
            </Writes>}
          </li>
        ))}
      </ul>}
    </div>
  )
}
