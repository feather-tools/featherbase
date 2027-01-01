import { iconButtonClasses } from './Button'
import { Maximize2, Minimize2 } from './icons'

// #1937: one sign for giving a record the whole page and for going back, in every app and the Admin: arrows out, arrows in.

/** The sign alone, for a link to the whole page. Give the link the name FULL_PAGE and iconButtonClasses. */
export const FullPageIcon = ({ full = false }: { full?: boolean }) => (full ? <Minimize2 aria-hidden size={16} /> : <Maximize2 aria-hidden size={16} />)
export const FULL_PAGE = 'Open Full Page'

/** The button beside Close on an open record. `at`: what a RecordList tells the record about its place. */
export function FullPageButton({ at }: { at: { full: boolean; setFull: (full: boolean) => void } }) {
  const label = at.full ? 'Back To The List' : FULL_PAGE
  return <button type="button" aria-label={label} title={label} data-testid={at.full ? 'half' : 'full'} className={iconButtonClasses('size-8 shrink-0')} onClick={() => at.setFull(!at.full)}><FullPageIcon full={at.full} /></button>
}
