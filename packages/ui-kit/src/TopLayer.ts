import { useLayoutEffect, type RefObject } from 'react'

/** Where a floating panel sits against the control that opened it. `list` is a dropdown's list: under its field, at
 *  least as wide, or above it where there is more room (placeList). `below-fit` is below, kept inside the window
 *  (placeCard): a peek card from a chip near the edge of a side panel (#1349, production bug of 20-Nov-2026). */
export type TopLayerPlace = 'list' | 'below-start' | 'below-end' | 'above-start' | 'right-end' | 'below-fit'

const GAP = 4

/** The widest a fitted card goes, and the room it keeps from the window's edges and from its control. */
export const CARD_WIDTH = 340
const EDGE = 8
const CARD_GAP = 6

export interface CardPlace { left: number; top: number; width: number; maxHeight: number; side: 'below' | 'above' }

/**
 * Where a fitted card goes: under its control, aligned to its left edge, shifted left as far as it must to stay in
 * the window, and above the control when there is no room below but there is more above. Never wider than the window,
 * nor taller than the room on its side.
 */
export function placeCard(control: { left: number; top: number; bottom: number }, card: { height: number },
  view: { width: number; height: number }): CardPlace {
  const width = Math.min(CARD_WIDTH, view.width - 2 * EDGE)
  const left = Math.max(EDGE, Math.min(control.left, view.width - width - EDGE))
  const below = control.bottom + CARD_GAP
  const roomBelow = view.height - EDGE - below
  const roomAbove = control.top - CARD_GAP - EDGE
  // Too tall for either side: the roomier one, and the card scrolls inside itself.
  const flip = card.height > roomBelow && (card.height <= roomAbove || roomAbove > roomBelow)
  return { left, top: flip ? Math.max(EDGE, control.top - CARD_GAP - card.height) : below, width, maxHeight: flip ? roomAbove : roomBelow, side: flip ? 'above' : 'below' }
}

const LIST_HEIGHT = 340
const LIST_WIDTH = 224

/** Where a dropdown's list goes: under its field, or above it when the room below is short and there is more above. */
export function placeList(field: { left: number; top: number; bottom: number; width: number }, list: { width: number },
  view: { width: number; height: number }): { left: number; minWidth: number; maxHeight: number; top?: number; bottom?: number } {
  const below = view.height - field.bottom - GAP - EDGE
  const above = field.top - GAP - EDGE
  const up = below < LIST_HEIGHT && above > below
  const minWidth = Math.min(Math.max(field.width, LIST_WIDTH), view.width - 2 * EDGE)
  const left = Math.max(EDGE, Math.min(field.left, view.width - Math.max(list.width, minWidth) - EDGE))
  const maxHeight = Math.min(LIST_HEIGHT, up ? above : below)
  return { left, minWidth, maxHeight, ...(up ? { bottom: view.height - field.top + GAP } : { top: field.bottom + GAP }) }
}

/**
 * A menu or picker opened from the sidebar floats above everything on the page, an app's own panels and
 * iframes included (a Dive report covered View As's list, 20-Nov-2026). It is lifted into the browser's top
 * layer (the Popover API) and placed beside its anchor with fixed coordinates, kept there on scroll and resize.
 * The panel stays where React drew it (inside the bar's shadow root, with its styles). A browser without the
 * Popover API keeps the panel's own placement.
 */
export function useTopLayer(open: boolean, panel: RefObject<HTMLElement | null>, anchor: RefObject<HTMLElement | null> | (() => HTMLElement | null), place: TopLayerPlace) {
  useLayoutEffect(() => {
    const el = panel.current
    const at = typeof anchor === 'function' ? anchor() : anchor.current
    if (!open || !el || !at || typeof el.showPopover !== 'function') return
    el.setAttribute('popover', 'manual')
    el.showPopover()
    function position() {
      const r = at!.getBoundingClientRect()
      const s = el!.style
      s.position = 'fixed'
      s.margin = '0'
      s.inset = 'auto'
      if (place === 'below-fit') {
        const read = el!.scrollTop
        s.maxHeight = '' // measured whole
        const p = placeCard(r, { height: el!.getBoundingClientRect().height }, { width: window.innerWidth, height: window.innerHeight })
        s.left = `${p.left}px`
        s.top = `${p.top}px`
        s.width = `${p.width}px`
        s.maxHeight = `${p.maxHeight}px`
        el!.scrollTop = read
        el!.dataset.side = p.side
        return
      }
      if (place === 'list') {
        s.width = 'max-content'
        s.maxWidth = `${Math.min(Math.max(r.width, 420), window.innerWidth - 2 * EDGE)}px`
        // As wide as its longest choice was when it opened: a search that leaves short ones does not shrink it.
        const width = el!.getBoundingClientRect().width
        const p = placeList(r, { width }, { width: window.innerWidth, height: window.innerHeight })
        for (const side of ['left', 'top', 'bottom', 'minWidth', 'maxHeight'] as const) s[side] = p[side] === undefined ? 'auto' : `${p[side]}px`
        s.minWidth = `${Math.max(p.minWidth, width)}px`
        return
      }
      if (place === 'below-start' || place === 'below-end') s.top = `${r.bottom + GAP}px`
      else s.bottom = `${window.innerHeight - (place === 'above-start' ? r.top - GAP : r.bottom)}px`
      // As far left as its control ends, unless that would push its own left edge out of the window; what is too
      // tall for the room below scrolls inside itself.
      if (place === 'below-end') {
        s.right = `${Math.min(window.innerWidth - r.right, window.innerWidth - EDGE - el!.getBoundingClientRect().width)}px`
        s.maxHeight = `${Math.max(160, window.innerHeight - r.bottom - GAP - EDGE)}px`
      }
      else s.left = `${place === 'right-end' ? r.right + 2 * GAP : r.left}px`
    }
    position()
    // A card's content may arrive after it opened: placed again at its new height.
    const grows = place === 'below-fit' && typeof ResizeObserver === 'function' ? new ResizeObserver(position) : null
    grows?.observe(el)
    window.addEventListener('resize', position)
    // Not its own scrolling: only what moves its control.
    const scrolled = (e: Event) => { if (!(e.target instanceof Node && el.contains(e.target))) position() }
    window.addEventListener('scroll', scrolled, true)
    return () => {
      grows?.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', scrolled, true)
      // A panel still on the page leaves the top layer; one React removed has left it already.
      if (el.isConnected) el.hidePopover()
    }
  }, [open, panel, anchor, place])
}

/** What a cover lifted into the top layer needs: the browser's popover box (centred, fitted, bordered, its own
 *  background) undone, so the cover fills the window as `fixed inset-0` would. */
export const TOP_LAYER_COVER = 'fixed inset-0 m-0 h-full max-h-none w-full max-w-none border-0'

/**
 * A window-filling cover (a modal's scrim) lifted into the browser's top layer while it is on the page: over
 * everything, whatever holds it. A cover from the shared bar stays in the bar's shadow root, where the
 * platform's styles are, instead of moving to an app's <body>, where they are not (Exit's question on
 * Forecasting, staging, 01-Dec-2026); and no sidebar holds it to its own width. Give the cover TOP_LAYER_COVER.
 */
export function useTopLayerCover(cover: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = cover.current
    // Only where the browser can lift it: a popover it cannot show is hidden.
    if (!el || typeof el.showPopover !== 'function') return
    el.setAttribute('popover', 'manual')
    el.showPopover()
    // A cover still on the page leaves the top layer; one React removed has left it already.
    return () => { if (el.isConnected) el.hidePopover?.() }
  }, [cover])
}
