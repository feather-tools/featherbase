import { useRef, type FormEvent, type ReactNode, type RefObject } from 'react'
import { Dialog as Root, DialogContent, DialogDescription, DialogFooter, DialogTitle } from './ui/dialog'

export interface DialogProps {
  /** The screen decides when it is open, and closes it. */
  open: boolean
  title: ReactNode
  /** One sentence saying what the window is for. A screen reader hears it with the title. */
  body?: ReactNode
  /** What the window holds: fields, a list. */
  children?: ReactNode
  /** Its buttons, in a row at the end: the way out first ("Cancel"), the one that goes ahead last. */
  actions?: ReactNode
  /** Why the action was refused. The window stays open, and a screen reader is told. */
  problem?: ReactNode
  /** Left without acting: Escape from anywhere, or a click outside the window. Its own button calls the same. */
  onClose: () => void
  /** The action is being carried out: Escape and a click outside do nothing. */
  busy?: boolean
  /** Makes the window a form, sent by Enter in a field or by its `type="submit"` button. */
  onSubmit?: () => void
  /** Where the focus starts, where that is not the first field or, without one, the first button. Not `autoFocus`: the
   *  window could no longer tell where the focus was before it. */
  startOn?: RefObject<HTMLElement | null>
  /** Where the focus goes when it closes, where that is not simply where it was: the button of a menu that closed as
   *  the window opened. */
  returnFocusTo?: RefObject<HTMLElement | null>
  /** Where it stands: the middle of the page, or nearer the top. */
  place?: 'middle' | 'upper'
  /** The window's size and spacing, where it differs (`max-w-2xl`). */
  className?: string
  testId?: string
  problemTestId?: string
}

const FIELD = 'input:not([type=hidden], [type=checkbox], [type=radio], [type=button], [type=submit]), textarea, select'

/** The first field. A field that opens a list as it is reached (a record picker) is left for the person to reach: the
 *  window itself has the focus then. `true`: no field, so the first button. */
function startIn(window: HTMLElement | null): HTMLElement | true {
  const field = [...window?.querySelectorAll<HTMLInputElement>(FIELD) ?? []].find((each) => !each.disabled)
  if (!field) return true
  return field.getAttribute('role') === 'combobox' ? window! : field
}

/**
 * A window over the page with content and actions (#2017): Retire with its reason, Merge Into… with its comparison.
 * While it is open it holds the keyboard (Tab stays inside), Escape and a click outside leave it, the page behind does
 * not scroll, and when it closes the focus goes back to where it was. It is drawn where it stands and lifted over
 * everything on the page. For a question with two answers use ConfirmDialog. Built on shadcn/ui's Dialog (./ui/dialog).
 */
export function Dialog({
  open, title, body, children, actions, problem, onClose, busy = false, onSubmit, startOn, returnFocusTo, place = 'middle', className, testId, problemTestId,
}: DialogProps) {
  const window = useRef<HTMLDivElement>(null)
  // A form drawn inside another on the page (React's tree, not the browser's) must not send the outer one.
  const form = onSubmit && <form onSubmit={(e: FormEvent) => { e.preventDefault(); e.stopPropagation(); onSubmit() }} />
  return (
    <Root open={open} onOpenChange={(next) => { if (!next && !busy) onClose() }}>
      <DialogContent ref={window} busy={busy} render={form} className={className} data-testid={testId} finalFocus={returnFocusTo}
        coverClassName={place === 'upper' ? 'items-start pt-[18vh]' : undefined}
        initialFocus={() => startOn?.current ?? startIn(window.current)}>
        <DialogTitle>{title}</DialogTitle>
        {body && <DialogDescription>{body}</DialogDescription>}
        {children}
        {problem && <p role="alert" className="mb-3 text-sm text-negative" data-testid={problemTestId}>{problem}</p>}
        {actions != null && <DialogFooter>{actions}</DialogFooter>}
      </DialogContent>
    </Root>
  )
}
