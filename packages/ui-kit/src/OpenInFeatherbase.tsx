import { inAdmin, rowHref } from 'shared'
import { buttonClasses } from './Button'
import { ExternalLink } from './icons'
import { usePlatformRead } from './platform'

/** #1954: the way from an app's own page of a record to the Admin's, for someone who can use the Admin; nothing for anyone
 *  else. An app puts it beside the record's title and declares nothing. In the Admin the record page has "Open in <App>". */
export function OpenInFeatherbase({ table, row, className }: { table: string; row: string; className?: string }) {
  const me = usePlatformRead<{ capabilities?: { admin?: boolean } }>('/api/whoami')
  if (me.data?.capabilities?.admin !== true) return null
  return (
    <a href={inAdmin(rowHref(table, row))} data-testid="open-in-featherbase" className={buttonClasses({ className: `gap-1.5 ${className ?? ''}` })}>
      Open in Featherbase
      <ExternalLink aria-hidden size={14} />
    </a>
  )
}
