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
import { raisedClasses } from '../Card'
import { OPEN_WINDOW, useOpenQuestion } from '../open-window'
import { TOP_LAYER_COVER, useTopLayerCover } from '../TopLayer'
import { cn } from '../lib/utils'

/** The one look of a window: white (raised) with a shadow. A window says its size (`max-w-2xl`), never its surface. */
export const windowClasses = (...size: (string | undefined)[]) => cn(raisedClasses('w-full p-4 outline-none'), ...size)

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

/** Keeps the focus in the window as its answer starts to be carried out, and when that ends. Every button goes off at
 *  the start, and a button that is off loses the focus to the page behind: the window itself has it then. */
function useFocusStays(cover: React.RefObject<HTMLElement | null>, busy: boolean) {
  const was = React.useRef(busy)
  React.useLayoutEffect(() => {
    if (was.current === busy) return
    was.current = busy
    const window = cover.current?.querySelector<HTMLElement>(OPEN_WINDOW)
    const held = (window?.getRootNode() as Document | ShadowRoot | undefined)?.activeElement
    if (window && (!held || !window.contains(held) || held.matches(':disabled'))) window.focus({ preventScroll: true })
  }, [cover, busy])
}

/** The cover: dims the page, centres the window, and is lifted over everything on the page. */
export function WindowCover({ className, busy = false, ...props }: DialogPrimitive.Viewport.Props & {
  /** The window's answer is being carried out. */
  busy?: boolean
}) {
  const cover = React.useRef<HTMLDivElement>(null)
  useTopLayerCover(cover)
  useOpenQuestion()
  useFocusStays(cover, busy)
  return (
    <DialogPrimitive.Viewport
      ref={cover}
      data-slot="window-cover"
      className={cn(TOP_LAYER_COVER, 'z-50 flex items-center justify-center bg-scrim/40 p-4 text-ink', className)}
      onMouseDown={(e) => {
        // The cover sits where the window was opened, which may be a part of the page that can hold the focus (a record
        // pane, a list). A press on the cover would give it the focus; it stays in the window instead.
        if (e.target === e.currentTarget) e.preventDefault()
      }}
      {...props}
    />
  )
}
