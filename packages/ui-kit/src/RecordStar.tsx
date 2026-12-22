// #1683: a person's star on one record, the same in the Admin and on any package's page. It reads and writes through
// the page's PlatformCalls (platform.ts), so a package puts it beside its own record and declares nothing.
import { useRef, useState } from 'react'
import { StarButton } from './StarButton'
import { Writes } from './LookOnly'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'

const STARS = '/api/stars'
/** The topic every read of the person's stars shares: a star changed in one place redraws the others, the platform's
 *  sidebar included. */
export const STARS_TOPIC = 'stars'

/** The person's own star on a record: `row` in a list, `title` beside the record's title. `name` is the record's
 *  readable name. Anyone who may read the record may star it, so there is nothing to ask first; the server still
 *  decides, and a refusal is shown in its words. */
export function RecordStar({ table, row, name, size }: { table: string; row: string; name: string; size?: 'row' | 'title' }) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  // One read serves every star on the page.
  const stars = usePlatformRead<{ stars: { table: string; row_id: string }[] }>(STARS, { topics: [STARS_TOPIC] })
  // What was just asked for, shown until the server's own answer is in.
  const [asked, setAsked] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const on = asked ?? !!stars.data?.stars.some((s) => s.table === table && s.row_id === row)

  // The star keeps the focus while it saves, so it is not disabled: a press meanwhile is what the person wants now, and
  // is saved after the one on its way.
  const wanted = useRef<boolean | null>(null)
  async function change(next: boolean) {
    const saving = wanted.current !== null
    wanted.current = next
    setAsked(next)
    if (saving) return
    setError(null)
    try {
      let saved: boolean | null = null
      while (saved !== wanted.current) {
        saved = wanted.current
        await (saved ? calls.put(STARS, { table, row_id: row }) : calls.delete(`${STARS}/${encodeURIComponent(table)}/${encodeURIComponent(row)}`))
        await changed(STARS_TOPIC)
      }
    } catch (err) {
      setError((err as { status?: number }).status ? (err as Error).message : 'The star was not saved')
    }
    wanted.current = null
    setAsked(null)
  }

  return (
    <Writes>
      <span className="relative inline-flex shrink-0" onBlur={() => setError(null)}>
        <StarButton on={on} name={name} size={size} disabled={!stars.data} onChange={(next) => void change(next)} />
        {/* over the page, below the star: it moves nothing in a list's row or beside a title */}
        {error && <span role="alert" className="absolute left-0 top-full z-10 mt-1 w-max max-w-64 whitespace-normal rounded-control border border-border bg-surface px-2 py-1 text-xs font-normal text-negative shadow-raised">{error}</span>}
      </span>
    </Writes>
  )
}
