import { RecordLink } from '@featherbase/ui-kit'
import { useOwnRecordPages } from './OpenInApp'
import type { Star } from '../lib/stars'

/** #1683: a starred record's name, opening where this person works with it. */
export function StarredLink({ star, onNavigate, className }: { star: Star; onNavigate: (href: string) => void; className?: string }) {
  const page = useOwnRecordPages()(star.table, star.row_id)
  return (
    <RecordLink table={star.table} rowId={star.row_id} name={star.title} canOpen={page !== null} href={page ?? undefined}
      onNavigate={onNavigate} className={className} />
  )
}
