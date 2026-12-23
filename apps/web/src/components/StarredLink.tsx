import { RecordLink } from '@featherbase/ui-kit'
import { useOwnRecordPages, useRecordWayHere } from './OpenInApp'
import type { Star } from '../lib/stars'

/** #1683: a starred record's name, opening where this person works with it: on an app's page, in that app (#1744). */
export function StarredLink({ star, onNavigate, className }: { star: Star; onNavigate: (href: string) => void; className?: string }) {
  const here = useRecordWayHere()(star.table, star.row_id)
  const elsewhere = useOwnRecordPages()(star.table, star.row_id)
  const page = here ?? elsewhere
  return (
    <RecordLink table={star.table} rowId={star.row_id} name={star.title} canOpen={page !== null} href={page ?? undefined}
      onNavigate={onNavigate} className={className} />
  )
}
