import { RecordLink } from '@featherbase/ui-kit'
import { useAppRecordPage } from './OpenInApp'
import { useCapabilities } from '../lib/session'
import type { Star } from '../lib/stars'

/** #1683: a starred record's name, opening where this person can use it: the Admin, or its app's own page for someone
 *  who can't use the Admin. With neither it is plain text, never a link to a page they are refused. */
export function StarredLink({ star, onNavigate, className }: { star: Star; onNavigate: (href: string) => void; className?: string }) {
  const admin = useCapabilities()?.admin === true
  const page = useAppRecordPage(star.table, star.row_id)
  return (
    <RecordLink table={star.table} rowId={star.row_id} name={star.title} canOpen={admin || !!page} href={admin ? undefined : page?.href}
      onNavigate={onNavigate} className={className} />
  )
}
