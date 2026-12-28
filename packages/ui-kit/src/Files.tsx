// FILE-002: the files on a record, the same in the Admin and on any app's page (#1657). Everyone who can open the
// record sees them; the server says who may add and which ones this person may remove. It reads and writes through the
// page's PlatformCalls (platform.ts).
import { useRef, useState, type MouseEvent } from 'react'
import { iconButtonClasses, touchLinkClasses, touchRowClasses } from './Button'
import { cardClasses } from './Card'
import { Writes } from './LookOnly'
import { rowCapabilitiesPath } from './Tags'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { saveFile } from './save-file'

/** Where one record's files are read. */
export const filesPath = (table: string, row: string) => `/api/files/${encodeURIComponent(table)}/${encodeURIComponent(row)}`

interface RecordFile {
  row_id: string
  file_name: string
  file_url: string
  is_private: boolean
  /** FILE-004: a small inline picture for an uploaded image, else null. */
  thumbnail_url: string | null
  may_remove: boolean
  /** Whether a browser shows it; any other kind is saved. */
  shown_in_place: boolean
}

/** One record's files: open one, attach one (private: it opens only for someone who can open the record), remove one
 *  with its ×. `readOnly`: the Table does not offer files (a setting of the Table, not of the person); a record with
 *  none then shows nothing. */
export function Files({ table, row, readOnly = false }: { table: string; row: string; readOnly?: boolean }) {
  const calls = usePlatform()
  // The record's own files path is the topic: every place showing them draws a change.
  const path = filesPath(table, row)
  const files = usePlatformRead<{ files: RecordFile[] }>(path)
  const may = usePlatformRead<{ upload?: boolean }>(readOnly ? null : rowCapabilitiesPath(table, row))
  const changed = usePlatformChange()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function change(work: () => Promise<unknown>, failed: string) {
    setError(null)
    try {
      await work()
    } catch (err) {
      // A refusal says why in the platform's words; anything else was not answered.
      const refused = (err as { status?: number }).status
      setError(refused ? (err as Error).message : failed)
      if (!refused) return
    }
    // Read again after a refusal too: the file may be gone already.
    await changed(path)
  }

  async function remove(file: RecordFile) {
    setRemoving(file.row_id)
    await change(() => calls.delete(`/api/table/File/${encodeURIComponent(file.row_id)}`), 'Delete failed')
    setRemoving(null)
  }

  // #1704: read through the page's calls, so as the account the page is using: the address alone goes with the
  // browser's cookie, which may be another account's.
  async function open(event: MouseEvent, file: RecordFile) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    setError(null)
    // Opened with the press itself: a browser blocks a tab opened later.
    const tab = file.shown_in_place ? window.open('', '_blank') : null
    if (tab) tab.opener = null
    try {
      const { blob, name, inPlace } = await calls.download(file.file_url)
      // The address is kept as long as the page: the tab may be reloaded, or its file saved from it.
      if (tab && inPlace) { tab.location.href = URL.createObjectURL(blob); return }
      saveFile(blob, name ?? file.file_name)
    } catch (err) {
      setError((err as { status?: number }).status ? (err as Error).message : 'The file could not be opened')
    }
    tab?.close()
  }

  async function attach(file: File) {
    setBusy(true)
    await change(() => calls.upload({ file, table, row }), 'Upload failed')
    setBusy(false)
    // the same file can be picked again
    if (input.current) input.current.value = ''
  }

  const listed = files.data?.files
  if (readOnly && !listed?.length && !files.error) return null

  return (
    <div className={cardClasses('min-w-0 p-4 [overflow-wrap:anywhere]')} data-testid="attachments-panel">
      <div className="mb-2 flex items-center justify-between">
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
      {listed?.length === 0 && (
        <p className="text-xs text-ink-subtle">No attachments</p>
      )}
      <ul className="space-y-1">
        {listed?.map((file) => (
          <li
            key={file.row_id}
            className="flex items-center justify-between gap-2 text-sm"
            data-testid="attachment-row"
          >
            {/* #173: no credential in the address: copied, or opened the browser's own way, it goes with the sign-in
                cookie. The server asks each time whether this person can open the record. */}
            <a
              href={file.file_url}
              onClick={(event) => void open(event, file)}
              target="_blank"
              rel="noreferrer"
              className={touchRowClasses('flex min-w-0 items-center gap-2 text-action hover:underline')}
            >
              {file.thumbnail_url ? (
                <img
                  src={file.thumbnail_url}
                  alt=""
                  data-testid="attachment-thumb"
                  className="h-8 w-8 shrink-0 rounded border border-border object-cover"
                />
              ) : null}
              <span className="min-w-0">{file.file_name}</span>
            </a>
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
      </ul>
    </div>
  )
}
