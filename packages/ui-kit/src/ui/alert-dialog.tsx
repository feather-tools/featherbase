// shadcn/ui's Alert Dialog (Base UI style, https://ui.shadcn.com/docs/components/base/alert-dialog), restyled to
// the kit's tokens on the way in (#1991). Private to the kit: apps and screens use ConfirmDialog (../ConfirmDialog).
//
// What differs from the file as shadcn ships it, and why:
// - Where it is drawn and what covers the page: ./window, the same for every window.
// - The buttons are the kit's own look (buttonClasses); shadcn's Button comes with the plain controls, later.
// - No Media part: no window here shows one.
import * as React from 'react'
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { buttonClasses } from '../Button'
import { raisedClasses } from '../Card'
import { cn } from '../lib/utils'
import { WindowCover, WindowPortal } from './window'

function AlertDialog({ ...props }: AlertDialogPrimitive.Root.Props) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />
}

function AlertDialogTrigger({ ...props }: AlertDialogPrimitive.Trigger.Props) {
  return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
}

function AlertDialogContent({
  className,
  onOutsidePress,
  busy,
  ...props
}: AlertDialogPrimitive.Popup.Props & {
  /** A press on the cover, outside the window. Base UI never closes an alert dialog for one; the kit's windows
   *  take it as the safe answer. */
  onOutsidePress?: () => void
  /** Its answer is being carried out. */
  busy?: boolean
}) {
  // Where the press began: text selected from inside the window to outside it ends in a click on the cover too.
  const fromInside = React.useRef(false)
  return (
    <WindowPortal>
      <WindowCover
        busy={busy}
        onPointerDown={(e) => { fromInside.current = e.target !== e.currentTarget }}
        onClick={(e) => { if (e.target === e.currentTarget && !fromInside.current) onOutsidePress?.(); fromInside.current = false }}>
        <AlertDialogPrimitive.Popup
          data-slot="alert-dialog-content"
          className={cn(raisedClasses('w-full max-w-lg p-4 outline-none'), className)}
          {...props}
        />
      </WindowCover>
    </WindowPortal>
  )
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="alert-dialog-header" className={cn(className)} {...props} />
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn('flex flex-wrap justify-end gap-2 [&>button]:whitespace-nowrap', className)}
      {...props}
    />
  )
}

function AlertDialogTitle({ className, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn('mb-2 text-base font-semibold text-ink', className)}
      {...props}
    />
  )
}

function AlertDialogDescription({ className, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn('mb-3 text-sm text-ink-muted', className)}
      {...props}
    />
  )
}

type ButtonLook = NonNullable<Parameters<typeof buttonClasses>[0]>['variant']

/** The answer that goes ahead. It does not close the window itself: the screen closes it once the answer is taken. */
function AlertDialogAction({ className, variant = 'primary', type = 'button', ...props }: React.ComponentProps<'button'> & { variant?: ButtonLook }) {
  return <button data-slot="alert-dialog-action" type={type} className={buttonClasses({ variant, className })} {...props} />
}

/** The safe answer: closes the window, as Escape does. */
function AlertDialogCancel({ className, variant = 'secondary', ...props }: AlertDialogPrimitive.Close.Props & { variant?: ButtonLook }) {
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-cancel"
      className={(state) => buttonClasses({ variant, className: typeof className === 'function' ? className(state) : className })}
      {...props}
    />
  )
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
}
