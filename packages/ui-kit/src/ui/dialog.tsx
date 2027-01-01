// shadcn/ui's Dialog (Base UI style, https://ui.shadcn.com/docs/components/base/dialog), restyled to the kit's tokens
// on the way in (#2017). Private to the kit: apps and screens use Dialog (../Dialog).
//
// What differs from the file as shadcn ships it, and why:
// - Where it is drawn and what covers the page: ./window, the same for every window.
// - No X in the corner: a window here has a button that says how it is left ("Cancel").
// - A window taller than the page scrolls inside itself.
import * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { raisedClasses } from '../Card'
import { cn } from '../lib/utils'
import { WindowCover, WindowPortal } from './window'

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogContent({ className, coverClassName, busy, ...props }: DialogPrimitive.Popup.Props & {
  /** Its action is being carried out. */
  busy?: boolean
  /** The cover's own classes: where on the page the window stands. */
  coverClassName?: string
}) {
  return (
    <WindowPortal>
      <WindowCover className={coverClassName} busy={busy}>
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          className={cn(raisedClasses('max-h-[90vh] w-full max-w-md overflow-y-auto p-4 outline-none'), className)}
          {...props}
        />
      </WindowCover>
    </WindowPortal>
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('mt-3 flex flex-wrap justify-end gap-2 [&>button]:whitespace-nowrap', className)}
      {...props}
    />
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('mb-2 text-base font-semibold text-ink', className)}
      {...props}
    />
  )
}

function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('mb-3 text-sm text-ink-muted', className)}
      {...props}
    />
  )
}

export { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle }
