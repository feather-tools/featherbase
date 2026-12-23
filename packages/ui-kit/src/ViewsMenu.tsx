// #1623: a list's Views menu: how the list is drawn, then the other ways to see its Table. #1665: the UI kit's, with
// what every list has, Rows and Choose Columns; the Admin adds its layouts, its other views and its Table default.
import { useState, type ReactNode } from 'react'
import { ActionDisclosure } from './ActionDisclosure'
import { ColumnChooser } from './ColumnChooser'
import type { ColumnArrangement, ListTableMeta } from './list-columns'
import { menuItemClasses, MENU_GROUP_CLASSES, MENU_HEADING_CLASSES } from './Menu'
import { Segmented } from './Segmented'

export function ViewsMenu({ compact, onCompact, columns, before, more, after }: {
  compact: boolean
  onCompact: (compact: boolean) => void
  /** Choose Columns: the Table's columns, those the list starts from, and this person's arrangement. */
  columns: { meta: ListTableMeta | undefined; defaults: Set<string>; arrangement: ColumnArrangement; disabled?: boolean; onChange: (next: Required<ColumnArrangement>) => void }
  /** The page's own group before Rows (the Admin's Layout). */
  before?: ReactNode
  /** The page's own items after Choose Columns; `close` shuts the menu. */
  more?: (close: () => void) => ReactNode
  /** The page's own groups at the foot. */
  after?: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const close = () => { setOpen(false); setChoosing(false) }
  return (
    <div className="relative">
      <ActionDisclosure label="Views" open={open} onOpenChange={setOpen}>
        {before}
        {/* #1348: Comfortable is the default; #1282 A4: this person's own choice, else the Table's default. */}
        <div className={MENU_GROUP_CLASSES}>
          <p className={MENU_HEADING_CLASSES} aria-hidden>Rows</p>
          <Segmented label="Rows" value={compact ? 'compact' : 'comfortable'}
            options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact Rows' }]}
            onChange={(value) => onCompact(value === 'compact')} />
        </div>
        <div className={MENU_GROUP_CLASSES}>
          <button type="button" className={menuItemClasses()} aria-expanded={choosing} data-testid="list-columns"
            onClick={() => { setOpen(false); setChoosing((o) => !o) }}>
            Choose Columns…
          </button>
          {more?.(close)}
        </div>
        {after?.(close)}
      </ActionDisclosure>
      {choosing && columns.meta && (
        <ColumnChooser meta={columns.meta} defaults={columns.defaults} arrangement={columns.arrangement} disabled={columns.disabled}
          onChange={columns.onChange} onClose={() => setChoosing(false)} />
      )}
    </div>
  )
}
