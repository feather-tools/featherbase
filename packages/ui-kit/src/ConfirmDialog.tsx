import { useRef, type ReactNode, type RefObject } from 'react'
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
  /** The words of the answer that goes ahead ("Delete"). Left out, there is none: asked again it would only be refused
   *  again, so what is left is the safe answer and the other ways out. */
  confirm?: string
  /** The answer that goes ahead waits for something: a count still being read. */
  confirmDisabled?: boolean
  /** How the answer that goes ahead looks: `danger` (the default) where something is lost, `primary` where not. */
  tone?: 'danger' | 'primary'
  /** The answer is being carried out: both answers wait, and Escape and a click outside do nothing. */
  busy?: boolean
  /** The going-ahead answer's words while it is carried out ("Deleting…"). */
  busyWords?: string
  /** Why the answer was refused. The window stays open, and a screen reader is told. */
  problem?: ReactNode
  /** `plain` where the refusal is advice that names a way out, rather than something gone wrong. */
  problemTone?: 'negative' | 'plain'
  /** Other ways out of the question, before the safe answer: "Retire Instead". */
  others?: { words: string; onChoose: () => void; tone?: 'danger' | 'primary' | 'secondary'; testId?: string }[]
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
  problemTestId?: string
}

/**
 * A question that must be answered before anything else (#1991): "Leave without saving?", "Delete 3 rows?". While it
 * is open it holds the keyboard (Tab stays inside), Escape and a click outside mean the safe answer, the page behind
 * does not scroll, and when it closes the focus goes back to where it was. It is drawn where it stands and lifted
 * over everything on the page, so it works inside the bar's and an open record's shadow root, over pinned headings
 * and over an app's frames. Built on shadcn/ui's Alert Dialog (./ui/alert-dialog).
 */
export function ConfirmDialog({
  open, title, body, cancel, confirm, confirmDisabled = false, tone = 'danger', busy = false, busyWords, problem, problemTone = 'negative', others = [], onCancel, onConfirm,
  returnFocusTo, className, testId, cancelTestId, confirmTestId, problemTestId,
}: ConfirmDialogProps) {
  const safe = () => { if (!busy) onCancel() }
  const safeButton = useRef<HTMLButtonElement>(null)
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) safe() }}>
      <AlertDialogContent busy={busy} className={className} data-testid={testId} onOutsidePress={safe} initialFocus={safeButton} finalFocus={returnFocusTo}>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        {body && <AlertDialogDescription>{body}</AlertDialogDescription>}
        {problem && <p role="alert" className={`mb-3 text-sm ${problemTone === 'plain' ? 'text-ink' : 'text-negative'}`} data-testid={problemTestId}>{problem}</p>}
        <AlertDialogFooter>
          {others.map((other) => (
            <AlertDialogAction key={other.words} variant={other.tone ?? 'secondary'} disabled={busy} onClick={other.onChoose} data-testid={other.testId}>{other.words}</AlertDialogAction>
          ))}
          <AlertDialogCancel ref={safeButton} disabled={busy} data-testid={cancelTestId}>{cancel}</AlertDialogCancel>
          {confirm && <AlertDialogAction variant={tone} disabled={busy || confirmDisabled} className="disabled:opacity-40" onClick={() => onConfirm()} data-testid={confirmTestId}>
            {busy && busyWords ? busyWords : confirm}
          </AlertDialogAction>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
