import { useId } from 'react'
import { buttonClasses } from './Button'
import { raisedClasses } from './Card'

type Words = (text: string) => string
const asWritten: Words = (text) => text

/** #1671: the question asked before unsaved edits are lost: Stay keeps them, the danger button goes ahead. */
export function UnsavedDialog({ open, title, body, stay, go, onStay, onGo, testId }: {
  open: boolean
  title: string
  body: string
  stay: string
  go: string
  onStay: () => void
  onGo: () => void
  testId: string
}) {
  const titleId = useId()
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40"
      onClick={() => onStay()}
      onKeyDown={(e) => e.key === 'Escape' && onStay()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid={testId}
        className={raisedClasses('w-full max-w-lg p-4')} onClick={(e) => e.stopPropagation()}>
        <h2 id={titleId} className="mb-2 text-base font-semibold text-ink">{title}</h2>
        <p className="mb-3 text-sm text-ink-muted">{body}</p>
        <div className="flex flex-wrap justify-end gap-2 [&>button]:whitespace-nowrap">
          <button autoFocus onClick={() => onStay()} className={buttonClasses()}>{stay}</button>
          <button onClick={() => onGo()} className={buttonClasses({ variant: 'danger' })}>{go}</button>
        </div>
      </div>
    </div>
  )
}

/** #1009, #1671: "Leave without saving?", while a form with unsaved edits is being left for another page. The page's
 *  router decides when: it opens this, and Stay or Leave without saving answers it. Reloading and closing the tab are
 *  asked by the browser (`useRecordForm` does that). `t` gives the page's own words, if it translates. */
export function LeaveWarning({ open, onStay, onLeave, t = asWritten }: {
  open: boolean
  onStay: () => void
  onLeave: () => void
  t?: Words
}) {
  return <UnsavedDialog open={open} testId="unsaved-leave-dialog"
    title={t('Leave without saving?')} body={t("Your changes to this form haven't been saved.")}
    stay={t('Stay')} go={t('Leave without saving')} onStay={onStay} onGo={onLeave} />
}
