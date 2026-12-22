// #1662: a record's PDF, from the Admin's print page or any package's page. It downloads through the kit's calls, so
// it goes with the page's sign-in and app versions and holds only what the person may read; a plain link carries
// neither and is refused once an app has had a migration. Not a write: downloading changes nothing.
import { useState } from 'react'
import { buttonClasses } from './Button'
import { usePlatform } from './platform'

/** Where the platform makes a record's PDF: its Table's default print format unless `format` names another
 *  (`standard` for the plain layout), and its letterhead unless `letterHead` names another (`none` for none). */
export function recordPdfPath(table: string, row: string, { format, letterHead }: { format?: string; letterHead?: string } = {}): string {
  const query = new URLSearchParams()
  if (format) query.set('format', format)
  if (letterHead) query.set('letter_head', letterHead)
  const path = `/api/print/${encodeURIComponent(table)}/${encodeURIComponent(row)}`
  return query.size ? `${path}?${query}` : path
}

/** Saves a file the way a link with `download` would. */
function save(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = name
  link.click()
  // A browser may start the download after the click returns (Safari does): the address stays a minute.
  setTimeout(() => URL.revokeObjectURL(href), 60_000)
}

export function RecordPdf({ table, row, format, letterHead }: { table: string; row: string; format?: string; letterHead?: string }) {
  const calls = usePlatform()
  const [making, setMaking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const download = async () => {
    setError(null)
    setMaking(true)
    try {
      const file = await calls.download(recordPdfPath(table, row, { format, letterHead }))
      save(file.blob, file.name ?? `${row}.pdf`)
    } catch (e) {
      // A refusal carries the platform's words and status; a PDF that never arrived carries no status.
      const refused = typeof (e as { status?: unknown } | null)?.status === 'number'
      setError(refused ? `The PDF could not be made: ${(e as Error).message}` : 'The PDF could not be made. Check your connection and try again.')
    } finally {
      setMaking(false)
    }
  }
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button type="button" onClick={download} disabled={making} aria-busy={making} className={buttonClasses()} data-testid="record-pdf">
        {making ? 'Making the PDF…' : 'Download PDF'}
      </button>
      {error && <span role="alert" className="text-sm text-negative" data-testid="record-pdf-error">{error}</span>}
    </span>
  )
}
