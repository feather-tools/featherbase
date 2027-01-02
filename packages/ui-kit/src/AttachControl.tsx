import { useRef, useState } from 'react'
import { buttonClasses, touchLinkClasses } from './Button'
import type { KitColumn } from './control-registry'
import { usePlatform } from './platform'

const same = (text: string) => text

/** A file for an Attach or Attach Image column: uploaded with the person's own rights, its address stored as the value,
 *  an image previewed, and a way to clear it. The row still has to be saved for the value to stay. */
export function AttachControl({ table, row, column, value, onChange, inputProps = {}, translate = same, private: asked }: {
  table: string
  row?: string
  column: KitColumn
  value: unknown
  onChange: (value: unknown) => void
  inputProps?: Record<string, unknown>
  translate?: (text: string) => string
  private?: boolean
}) {
  const calls = usePlatform()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fieldLabel = translate(column.label ?? column.column_name)
  const isImage = column.column_type === 'Attach Image'
  // Private unless the page asks otherwise or the column says its files are public (#1728).
  const isPrivate = asked ?? !column.public_files
  // A private file's address carries no credential: the <img>/<a> request is same-origin, so the sign-in cookie
  // authenticates it.
  const url = typeof value === 'string' && value ? value : null

  async function upload(file: File) {
    setBusy(true)
    setUploadError(null)
    try {
      const body = await calls.upload<{ file_url: string }>({ file, table, row, column: column.column_name, private: isPrivate })
      onChange(body.file_url)
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div data-field={column.column_name} data-fieldtype={column.column_type}>
      <input {...inputProps} ref={inputRef} type="file" accept={isImage ? 'image/*' : undefined} className="hidden" data-attach-input={column.column_name}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
      {url ? (
        <div>
          {isImage && (
            <img src={url} alt={column.label ?? column.column_name} data-testid={`attach-preview-${column.column_name}`} className="mb-2 max-h-40 rounded-md border border-border" />
          )}
          <div className="flex items-center gap-2 text-sm">
            <a href={url} target="_blank" rel="noreferrer" className={touchLinkClasses('min-w-0 text-action hover:underline')} data-testid={`attach-link-${column.column_name}`}>
              {url.split('/').pop()?.replace(/^[0-9a-f]{16}_/, '')}
            </a>
            {!column.read_only && (
              <button type="button" data-choice="" aria-label={`Clear ${fieldLabel}`} onClick={() => onChange(null)} data-testid={`attach-clear-${column.column_name}`}
                className={touchLinkClasses('shrink-0 text-xs text-ink-subtle hover:text-negative')}>
                Clear
              </button>
            )}
          </div>
        </div>
      ) : (
        <button type="button" aria-label={`${busy ? 'Uploading' : `Attach ${isImage ? 'image' : 'file'}`} — ${fieldLabel}`}
          onClick={() => inputRef.current?.click()} disabled={Boolean(column.read_only) || busy} data-testid={`attach-btn-${column.column_name}`}
          className={buttonClasses({ className: 'text-sm' })}>
          {busy ? 'Uploading…' : `Attach ${isImage ? 'image' : 'file'}`}
        </button>
      )}
      {uploadError && <p className="mt-1 text-xs text-negative">{uploadError}</p>}
    </div>
  )
}
