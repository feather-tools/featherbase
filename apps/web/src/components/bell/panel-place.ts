import { useSyncExternalStore } from 'react'
import { rememberShown, shownLast } from '../../lib/frame-memory'
import { getSessionUser } from '../../lib/api'

// #1669: whether the list of notifications stands open beside the page. It stays while other pages open, in this app or
// another, so the tab remembers it with the rest of the frame (lib/frame-memory.ts), for this person. It is no choice of
// theirs to follow them to another device.

/** How wide the list is, beside the page. */
export const PANEL_WIDTH = 'clamp(24rem, 38vw, 548px)'
/** In a window narrower than this the list lies over the page instead of beside it, and goes once something is opened. */
export const PANEL_FLOATS_QUERY = '(width < 64rem)'

export interface OpenPanel {
  /** The page it was opened on, where Back To leads. */
  from: { href: string; name?: string }
  /** How many notices it shows, once Show Earlier was pressed. */
  limit?: number
  /** How far it was scrolled when the last page was left. */
  top?: number
}

const KEY = 'bell'
const listeners = new Set<() => void>()
const now = (): OpenPanel | undefined => { const user = getSessionUser()?.row_id; return user ? shownLast<OpenPanel>(user, KEY) : undefined }
function put(panel: OpenPanel | undefined) {
  const user = getSessionUser()?.row_id
  if (user) rememberShown(user, KEY, panel)
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

/** The open list, or undefined while it is closed. */
export const useOpenPanel = (): OpenPanel | undefined => useSyncExternalStore(subscribe, now, now)
export const openPanel = (from: OpenPanel['from']) => put({ from })
export const closePanel = () => put(undefined)
/** What the open list is to remember; nothing once it is closed. */
export const keepInPanel = (part: Pick<OpenPanel, 'limit' | 'top'>) => { const panel = now(); if (panel) put({ ...panel, ...part }) }
