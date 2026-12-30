import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { PanePlaceValue } from '@featherbase/ui-kit'
import { NAVIGATION_SETTINGS } from 'shared'
import { api, getToken } from './api'
import { decodeRecent, encodePath, rememberWalk, type NavPath } from './nav-path'

// #910 D2: what one person chose for walking between rows, kept in their
// server-side settings beside each list's (`/api/user_settings`), so it
// follows them across sign-ins and devices: where the drill pane sits, and
// their last ten walks — as identities, named afresh whenever shown.

/** The settings record that is not one Table's: the person's navigation (shared with the server). */
export { NAVIGATION_SETTINGS }

interface Stored {
  panePlace?: PanePlaceValue
  recentPaths?: unknown[]
  /** #1288: when each remembered walk was last taken (epoch ms), keyed by the walk's encoding. */
  recentPathTimes?: Record<string, unknown>
  /** #1650: whether the starred records are unfolded in the sidebar. */
  starredOpen?: boolean
  /** #1906: whether the sidebar's starred and recent places are those of every app, or of the one the person is in. */
  recallIn?: 'all' | 'app'
  /** #1906: whether Recently Opened is folded away. */
  recentsFolded?: boolean
  /** #1654: whether the questions waiting for this person are unfolded in the sidebar. */
  questionsOpen?: boolean
}

/** The Admin sidebar's saved views (GET /api/saved_views/sidebar), under the
 *  saved-views prefix every view change invalidates. */
export const SIDEBAR_VIEWS_KEY = ['saved-views', '__sidebar'] as const

const KEY = ['user-settings', NAVIGATION_SETTINGS]
/** `read`: the server has answered. A choice made before that is shown at once, and is not all there is. */
interface Kept { read: boolean; settings: Stored | null }

// Saves carry whole snapshots (every recent walk), and every pane and path
// bar holds this hook, so one chain for them all keeps the writes in
// interaction order, as ListView's persist does: a slower earlier save
// cannot land after a newer one and bring back an older walk.
let settingsWrite: Promise<unknown> = Promise.resolve()
/** What this sign-in chose on this page. An answer that was on its way when they chose does not take it back. */
let chosen: { by: string | null; settings: Stored } = { by: null, settings: {} }
const PLACES: PanePlaceValue[] = ['auto', 'right', 'bottom']
const MINUTE = 60_000

export function useNavigationSettings() {
  const queryClient = useQueryClient()
  const stored = useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<Kept> => {
      const kept = await api.get<{ settings: Stored | null }>(`/api/user_settings/${NAVIGATION_SETTINGS}`)
      return { read: true, settings: { ...kept.settings, ...(chosen.by === getToken() && chosen.settings) } }
    },
    retry: false,
    staleTime: Infinity,
  })
  const settings = stored.data?.settings ?? {}
  // Also when it could not be read: what is chosen then is kept for this visit.
  const ready = stored.data?.read === true || stored.isError
  const save = (next: Stored) => {
    queryClient.setQueryData<Kept>(KEY, { read: ready, settings: { ...settings, ...next } })
    // A save merges into the person's record; one that fails keeps the
    // choice for this visit only.
    const token = getToken()
    chosen = { by: token, settings: { ...(chosen.by === token && chosen.settings), ...next } }
    settingsWrite = settingsWrite
      .then(() => {
        // A queued save belongs to the sign-in that made it.
        if (getToken() !== token) return
        return api.put(`/api/user_settings/${NAVIGATION_SETTINGS}`, next)
      })
      .catch(() => {})
  }
  const recent = decodeRecent(settings.recentPaths)
  const times = settings.recentPathTimes && typeof settings.recentPathTimes === 'object' ? settings.recentPathTimes : {}
  // #1288: a walk remembered before walks had times sorts as the oldest.
  const takenAt = (path: NavPath) => {
    const at = times[encodePath(path)]
    return typeof at === 'number' && Number.isFinite(at) ? at : 0
  }
  return {
    starredOpen: settings.starredOpen === true,
    setStarredOpen: (starredOpen: boolean) => save({ starredOpen }),
    recallIn: settings.recallIn === 'app' ? 'app' as const : 'all' as const,
    setRecallIn: (recallIn: 'all' | 'app') => save({ recallIn }),
    recentsFolded: settings.recentsFolded === true,
    setRecentsFolded: (recentsFolded: boolean) => save({ recentsFolded }),
    questionsOpen: settings.questionsOpen === true,
    setQuestionsOpen: (questionsOpen: boolean) => save({ questionsOpen }),
    ready,
    panePlace: PLACES.includes(settings.panePlace as PanePlaceValue) ? settings.panePlace! : 'auto',
    setPanePlace: (panePlace: PanePlaceValue) => save({ panePlace }),
    recent,
    /** #1288: the remembered walks with when each was last taken, newest first, for Recently Opened. */
    walks: recent.map((path) => ({ path, at: takenAt(path) })),
    /** Remembers the walk the person is on; unchanged walks are not saved again. */
    remember: (path: NavPath, now = Date.now()) => {
      const next = rememberWalk(recent, path)
      const encoded = next.map(encodePath)
      const unchanged = JSON.stringify(encoded) === JSON.stringify(recent.map(encodePath))
      // The newest walk taken again moves up Recently Opened; at most once a minute, so stepping along it saves nothing.
      if (unchanged && !(next.length && encodePath(next[0]) === encodePath(path.steps.length > 1 ? { steps: path.steps.slice(0, path.at + 1), at: path.at } : path) && now - takenAt(next[0]) > MINUTE)) return
      // The walk at the head was just taken; the others keep their times.
      const kept = Object.fromEntries(encoded.map((key, i) => [key, i === 0 ? now : takenAt(next[i])]))
      save({ recentPaths: encoded, recentPathTimes: kept })
    },
  }
}
