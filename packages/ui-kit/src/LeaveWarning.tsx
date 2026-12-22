import { buttonClasses } from './Button'
import { raisedClasses } from './Card'

/** #1009, #1671: "Leave without saving?", while a form with unsaved edits is being left for another page. The page's
 *  router decides when: it opens this, and Stay or Leave without saving answers it. Reloading and closing the tab are
 *  asked by the browser (`useRecordForm` does that). `t` gives the page's own words, if it translates. */
export function LeaveWarning({ open, onStay, onLeave, t = (text) => text }: {
  open: boolean
  onStay: () => void
  onLeave: () => void
  t?: (text: string) => string
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40"
      onClick={() => onStay()}
      onKeyDown={(e) => e.key === 'Escape' && onStay()}>
      <div role="dialog" aria-modal="true" aria-labelledby="unsaved-leave-title" data-testid="unsaved-leave-dialog"
        className={raisedClasses('w-full max-w-lg p-4')} onClick={(e) => e.stopPropagation()}>
        <h2 id="unsaved-leave-title" className="mb-2 text-base font-semibold text-ink">{t('Leave without saving?')}</h2>
        <p className="mb-3 text-sm text-ink-muted">{t("Your changes to this form haven't been saved.")}</p>
        <div className="flex flex-wrap justify-end gap-2 [&>button]:whitespace-nowrap">
          <button autoFocus onClick={() => onStay()} className={buttonClasses()}>{t('Stay')}</button>
          <button onClick={() => onLeave()} className={buttonClasses({ variant: 'danger' })}>{t('Leave without saving')}</button>
        </div>
      </div>
    </div>
  )
}
