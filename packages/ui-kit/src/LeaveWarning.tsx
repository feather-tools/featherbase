import { ConfirmDialog } from './ConfirmDialog'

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
  return <ConfirmDialog open={open} testId={testId} title={title} body={body} cancel={stay} confirm={go} onCancel={onStay} onConfirm={onGo} />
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
