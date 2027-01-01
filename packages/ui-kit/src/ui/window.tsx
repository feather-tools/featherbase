// Where every window of the kit is drawn, and what covers the page behind it: shared by shadcn/ui's Dialog (./dialog) and
// Alert Dialog (./alert-dialog), whose portal and viewport are the same Base UI parts (#1991, #2017). Private to the kit.
//
// What differs from shadcn's files, and why:
// - Where it is drawn. shadcn moves the window to the end of <body>. Here it stays where React drew it and is lifted
//   into the browser's top layer (../TopLayer). So inside a shadow root (the bar, the sidebar, an open record) it
//   keeps the platform's styles; it is over pinned headers and an app's frames whatever their z-index; and it sits
//   inside the View as write part that opened it (../LookOnly finds write controls by where they sit).
// - The cover is one element (Base UI's Viewport): it dims the page and centres the window. shadcn's separate
//   Backdrop is gone, and so are its animations: the kit's windows open at once.
import * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { useOpenQuestion } from '../open-window'
import { TOP_LAYER_COVER, useTopLayerCover } from '../TopLayer'
import { cn } from '../lib/utils'

/** Draws the window where this stands, not at the end of <body>: the one place that says where windows go. */
export function WindowPortal({ children, ...props }: Omit<DialogPrimitive.Portal.Props, 'container'>) {
  const [room, setRoom] = React.useState<HTMLElement | null>(null)
  return (
    <>
      <span ref={setRoom} data-slot="window-room" className="contents" />
      {/* `contents`: neither the room nor the portal's own element is a box, so a flex or grid parent gains no item. */}
      <DialogPrimitive.Portal data-slot="window-portal" className="contents" container={room} {...props}>
        {children}
      </DialogPrimitive.Portal>
    </>
  )
}

/** The cover: dims the page, centres the window, and is lifted over everything on the page. */
export function WindowCover({ className, ...props }: DialogPrimitive.Viewport.Props) {
  const cover = React.useRef<HTMLDivElement>(null)
  useTopLayerCover(cover)
  useOpenQuestion()
  return (
    <DialogPrimitive.Viewport
      ref={cover}
      data-slot="window-cover"
      className={cn(TOP_LAYER_COVER, 'z-50 flex items-center justify-center bg-scrim/40 p-4 text-ink', className)}
      {...props}
    />
  )
}
