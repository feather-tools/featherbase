// #1683: a person's star on one record, the same in the Admin and on any app's page. It reads and writes through
// the page's PlatformCalls (platform.ts), so an app puts it beside its own record and declares nothing.
import { useRef, useState } from 'react'
import { StarButton } from './StarButton'
import { Writes } from './LookOnly'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'

const STARS = '/api/stars'
interface Stars {
  stars: { table: string; row_id: string }[]
  /** The Tables whose outside data source has not answered yet. */
  waiting_for?: string[]
}
/** The topic every read of the person's stars shares: a star changed in one place redraws the others, the platform's
 *  sidebar included. */
export const STARS_TOPIC = 'stars'

/** The person's stars. One read serves every star on the page. `known`: whether those on this Table are in. */
export function useStars(on = true) {
  const first = usePlatformRead<Stars>(on ? STARS : null, { topics: [STARS_TOPIC] })
  // #1682: an outside data source that is slow holds back only the stars on its own Tables, which are read again.
  const waiting = first.data?.waiting_for
  const whole = usePlatformRead<Stars>(waiting ? `${STARS}?wait=all` : null, { topics: [STARS_TOPIC] })
  const stars = (whole.data ?? first.data)?.stars
  return {
    known: (table: string) => !!stars && (!waiting?.includes(table) || !!whole.data || !!whole.error),
    has: (table: string, row: string) => !!stars?.some((s) => s.table === table && s.row_id === row),
    /** There only when they could not be read: it asks for them again. */
    retry: !stars && first.error ? () => void first.refresh() : undefined,
  }
}

/** The person's own star on a record: `row` in a list, `title` beside the record's title. `name` is the record's
 *  readable name. Anyone who may read the record may star it, so there is nothing to ask first; the server still
 *  decides, and a refusal is shown in its words. */
export function RecordStar({ table, row, name, size }: { table: string; row: string; name: string; size?: 'row' | 'title' }) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const stars = useStars()
  // What was just asked for, shown until the server's own answer is in.
  const [asked, setAsked] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const on = asked ?? stars.has(table, row)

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
        <StarButton on={on} name={name} size={size} disabled={!stars.known(table) && !stars.retry} onChange={(next) => void change(next)}
          onRetry={stars.retry} />
        {/* over the page, below the star: it moves nothing in a list's row or beside a title */}
        {error && <span role="alert" className="absolute left-0 top-full z-10 mt-1 w-max max-w-64 whitespace-normal rounded-control border border-border bg-surface px-2 py-1 text-xs font-normal text-negative shadow-raised">{error}</span>}
      </span>
    </Writes>
  )
}
