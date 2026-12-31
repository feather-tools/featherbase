import { useEffect, useRef, useState } from 'react'
import type { Notice, Notices } from 'shared'
import { usePlatform, usePlatformChange, usePlatformRead } from '@featherbase/ui-kit'
import { getSessionUser } from '../../lib/api'
import { useRemembered } from '../../lib/frame-memory'

// #1669: a person's notices as the bell shows them: the number, the list, and marking. The server decides whose they are,
// what they say and what may be marked; this keeps the number and the list drawn from the same answers.

const TOPICS = ['notices']
/** How many are shown at first, how many more Show Earlier adds, and the most the platform gives. */
export const PAGE = 50
const MOST = 1000
/** As many as the next page draws at once from the tab's memory. */
const REMEMBERED = 100

export interface Bell {
  unread: number
  /** Undefined until it is first read. */
  list?: { notices: Notice[]; earlier: boolean; mayMark: boolean }
  /** The list could not be read. */
  failed: boolean
  again: () => void
  markRead: (notice: Notice) => void
  markAll: () => void
  /** Mark All As Read was just used: how many it marked, and the way back. */
  marked?: { count: number; undo: () => void }
  /** Why the last mark was refused. */
  refused?: string
  /** What the last mark said is no longer of use. */
  forget: () => void
}

/** `limit`: how many of the newest; null while no list is shown, and only the number is read. */
export function useNotices(limit: number | null): Bell {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const refresh = () => changed(...TOPICS)
  const person = getSessionUser()?.row_id
  const count = usePlatformRead<{ count: number }>('/api/unread_count', { topics: TOPICS }).data
  const read = usePlatformRead<Notices>(limit === null ? null : `/api/notices?limit=${limit}`, { topics: TOPICS })
  // Shown as read from the press on, and put back if the platform refuses. `less`: by how many the number goes down,
  // until the number itself has been read again.
  const [going, setGoing] = useState<readonly string[]>([])
  const [less, setLess] = useState<{ than?: object; by: number }>({ by: 0 })
  const [undoable, setUndoable] = useState<string[]>()
  const [refused, setRefused] = useState<string>()

  const latest = useRef(refresh)
  latest.current = refresh
  useEffect(() => {
    if (!person || !calls.listen) return
    const channel = `user:${person}`
    return calls.listen([channel], (e) => {
      if ((e.channel === channel && e.event === 'notification') || (e.channel === 'system' && e.event === 'reconnected')) void latest.current()
    })
  }, [calls, person])

  // While more are read, those already there stay.
  const last = useRef<Notices>(undefined)
  if (read.data) last.current = read.data
  const failed = read.error !== undefined && last.current === undefined
  const here = last.current && { ...last.current, notices: last.current.notices.map((n) => (!n.read && going.includes(n.id) ? { ...n, read: true } : n)) }
  const kept = useRemembered('notices', here && { ...here, notices: here.notices.slice(0, REMEMBERED) })
  const list = limit === null || failed ? undefined : here ?? kept
  const unread = useRemembered('unread', count && Math.max(0, count.count - (less.than === count ? less.by : 0))) ?? 0

  async function mark(body: { ids: string[]; read: boolean } | { up_to: string; read: true }, shown: string[], by: number): Promise<string[] | undefined> {
    setRefused(undefined)
    setUndoable(undefined)
    setGoing((all) => [...all, ...shown])
    setLess((was) => ({ than: count, by: by + (was.than === count ? was.by : 0) }))
    const back = () => setGoing((all) => all.filter((id) => !shown.includes(id)))
    try {
      // The page may be left for what the notice is about before this is answered.
      const { ids } = await calls.put<{ ids: string[] }>('/api/notices/read', body, { keepalive: true })
      await refresh()
      back()
      return ids
    } catch (error) {
      setRefused((error as { status?: number }).status ? (error as Error).message : 'That did not reach Featherbase. Try again.')
      setLess({ by: 0 })
      back()
      await refresh()
    }
  }

  return {
    unread, failed, refused,
    list: list && { notices: list.notices, earlier: list.earlier && (limit ?? 0) < MOST, mayMark: list.may_mark },
    again: () => void refresh(),
    markRead: (notice) => { if (list?.may_mark && !notice.read) void mark({ ids: [notice.id], read: true }, [notice.id], 1) },
    // Up to the newest one shown, so that one arriving meanwhile stays unread.
    markAll: () => {
      const newest = list?.notices[0]
      if (newest) void mark({ up_to: newest.id, read: true }, list.notices.map((n) => n.id), unread).then((ids) => { if (ids?.length) setUndoable(ids) })
    },
    marked: undoable && { count: undoable.length, undo: () => void mark({ ids: undoable, read: false }, [], 0) },
    forget: () => { setUndoable(undefined); setRefused(undefined) },
  }
}
