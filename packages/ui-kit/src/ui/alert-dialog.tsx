// shadcn/ui's Alert Dialog (Base UI style, https://ui.shadcn.com/docs/components/base/alert-dialog), restyled to
// the kit's tokens on the way in (#1991). Private to the kit: apps and screens use ConfirmDialog (../ConfirmDialog).
//
// What differs from the file as shadcn ships it, and why:
// - Where it is drawn. shadcn moves the window to the end of <body>. Here it stays where React drew it and is lifted
//   into the browser's top layer (../TopLayer). So inside a shadow root (the bar, the sidebar, an open record) it
//   keeps the platform's styles; it is over pinned headers and an app's frames whatever their z-index; and it sits
//   inside the View as write part that opened it (../LookOnly finds write controls by where they sit).
// - The cover is one element (Base UI's Viewport): it dims the page and centres the window. shadcn's separate
//   Backdrop is gone, and so are its animations: the kit's windows open at once.
// - The buttons are the kit's own look (buttonClasses); shadcn's Button comes with the plain controls, later.
// - No Media part: no window here shows one.
import * as React from 'react'
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { buttonClasses } from '../Button'
import { raisedClasses } from '../Card'
import { useOpenQuestion } from '../open-window'
import { TOP_LAYER_COVER, useTopLayerCover } from '../TopLayer'
import { cn } from '../lib/utils'

function AlertDialog({ ...props }: AlertDialogPrimitive.Root.Props) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />
}

function AlertDialogTrigger({ ...props }: AlertDialogPrimitive.Trigger.Props) {
  return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
}

/** Draws the window where this stands, not at the end of <body>: the one place that says where windows go. */
function AlertDialogPortal({ children, ...props }: Omit<AlertDialogPrimitive.Portal.Props, 'container'>) {
  const [room, setRoom] = React.useState<HTMLElement | null>(null)
  return (
    <>
      <span ref={setRoom} data-slot="alert-dialog-room" className="contents" />
      {/* `contents`: neither the room nor the portal's own element is a box, so a flex or grid parent gains no item. */}
      <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" className="contents" container={room} {...props}>
        {children}
      </AlertDialogPrimitive.Portal>
    </>
  )
}

/** The cover: dims the page, centres the window, and is lifted over everything on the page. */
function AlertDialogOverlay({ className, ...props }: AlertDialogPrimitive.Viewport.Props) {
  const cover = React.useRef<HTMLDivElement>(null)
  useTopLayerCover(cover)
  useOpenQuestion()
  return (
    <AlertDialogPrimitive.Viewport
      ref={cover}
      data-slot="alert-dialog-overlay"
      className={cn(TOP_LAYER_COVER, 'z-50 flex items-center justify-center bg-scrim/40 p-4 text-ink', className)}
      {...props}
    />
  )
}

function AlertDialogContent({
  className,
  onOutsidePress,
  ...props
}: AlertDialogPrimitive.Popup.Props & {
  /** A press on the cover, outside the window. Base UI never closes an alert dialog for one; the kit's windows
   *  take it as the safe answer. */
  onOutsidePress?: () => void
}) {
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay onClick={(e) => { if (e.target === e.currentTarget) onOutsidePress?.() }}>
        <AlertDialogPrimitive.Popup
          data-slot="alert-dialog-content"
          className={cn(raisedClasses('w-full max-w-lg p-4 outline-none'), className)}
          {...props}
        />
      </AlertDialogOverlay>
    </AlertDialogPortal>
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
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
}
