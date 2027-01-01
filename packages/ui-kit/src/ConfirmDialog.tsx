import type { ReactNode, RefObject } from 'react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from './ui/alert-dialog'

export interface ConfirmDialogProps {
  /** The screen decides when it is asked, and closes it once it is answered. */
  open: boolean
  /** The question, as the window's title. */
  title: ReactNode
  /** One sentence saying what the answer does. A screen reader hears it with the title. */
  body?: ReactNode
  /** The safe answer's words ("Stay", "Cancel"). The focus starts on it. */
  cancel: string
  /** The words of the answer that goes ahead ("Delete"). */
  confirm: string
  /** How the answer that goes ahead looks: `danger` (the default) where something is lost, `primary` where not. */
  tone?: 'danger' | 'primary'
  /** The answer is being carried out: both answers wait, and Escape and a click outside do nothing. */
  busy?: boolean
  /** The going-ahead answer's words while it is carried out ("Deleting…"). */
  busyWords?: string
  /** The safe answer: its button, Escape from anywhere, or a click outside the window. */
  onCancel: () => void
  onConfirm: () => void
  /** Where the focus goes when it closes, where that is not simply where it was: the button that opened it, in a
   *  browser that does not focus a button on a click. */
  returnFocusTo?: RefObject<HTMLElement | null>
  /** The window's size and spacing, where it differs (`max-w-md`). */
  className?: string
  testId?: string
  cancelTestId?: string
  confirmTestId?: string
}

/**
 * A question that must be answered before anything else (#1991): "Leave without saving?", "Delete 3 rows?". While it
 * is open it holds the keyboard (Tab stays inside), Escape and a click outside mean the safe answer, the page behind
 * does not scroll, and when it closes the focus goes back to where it was. It is drawn where it stands and lifted
 * over everything on the page, so it works inside the bar's and an open record's shadow root, over pinned headings
 * and over an app's frames. Built on shadcn/ui's Alert Dialog (./ui/alert-dialog).
 */
export function ConfirmDialog({
  open, title, body, cancel, confirm, tone = 'danger', busy = false, busyWords, onCancel, onConfirm, returnFocusTo, className, testId, cancelTestId, confirmTestId,
}: ConfirmDialogProps) {
  const safe = () => { if (!busy) onCancel() }
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) safe() }}>
      <AlertDialogContent className={className} data-testid={testId} onOutsidePress={safe} finalFocus={returnFocusTo}>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        {body != null && <AlertDialogDescription>{body}</AlertDialogDescription>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} data-testid={cancelTestId}>{cancel}</AlertDialogCancel>
          <AlertDialogAction variant={tone} disabled={busy} className="disabled:opacity-40" onClick={() => onConfirm()} data-testid={confirmTestId}>
            {busy && busyWords ? busyWords : confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
