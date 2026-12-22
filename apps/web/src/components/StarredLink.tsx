import { RecordLink } from '@featherbase/ui-kit'
import { useAppRecordPage } from './OpenInApp'
import { useCapabilities } from '../lib/session'
import type { Star } from '../lib/stars'

/** #1683: a starred record's name, opening where this person works with it. A System Manager opens it in the Admin.
 *  Anyone else opens its app's own page where it has one: a single row shared with a person already lets them into the
 *  Admin, so that alone doesn't mean they work there. Without such a page it opens in the Admin for those who can use
 *  it, and is plain text for the rest, never a link to a page they are refused. */
export function StarredLink({ star, onNavigate, className }: { star: Star; onNavigate: (href: string) => void; className?: string }) {
  const can = useCapabilities()
  const page = useAppRecordPage(star.table, star.row_id)
  const own = can && !can.manage ? page : null
  return (
    <RecordLink table={star.table} rowId={star.row_id} name={star.title} canOpen={!!own || can?.admin === true} href={own?.href}
      onNavigate={onNavigate} className={className} />
  )
}
