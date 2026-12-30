// #1904: the row that was just added to a list, so that nobody has to look for it.
import { useEffect, useRef, useState } from 'react'

/** A page says that it added something without always saying what, and its rows may come in before that or after. A row
 *  seen for the first time within this long, either way, is the one. */
const NEAR = 8000

/** `ids`: the list's rows; `open`: the open record. `id`: the row just added, until the person goes on to another. */
export function useAdded(ids: string[], open: string | null) {
  const [id, setId] = useState<string | null>(null)
  /** When each row was first here; those the list opened with, never. `since`: when it had its first ones. */
  const seen = useRef<Map<string, number>>(null), waiting = useRef(0), since = useRef(0)
  const key = ids.join()
  useEffect(() => {
    const now = Date.now()
    if (!seen.current) {
      if (!ids.length) return
      since.current = now
      seen.current = new Map(waiting.current ? [] : ids.map((each) => [each, 0]))
      if (!waiting.current) return
    }
    const come = ids.filter((each) => !seen.current!.has(each))
    for (const each of come) seen.current!.set(each, now)
    if (come.length === 1 && now - waiting.current < NEAR) { waiting.current = 0; setId(come[0]!) }
  }, [key])
  // Another record opened by hand: what was added has been seen.
  const was = useRef(open)
  useEffect(() => { if (open !== was.current && open !== id) setId(null); was.current = open }, [open])
  return { id, /** Enter in a box that adds: a row that comes in next is the one. */ expect() { waiting.current = Date.now() }, now(added?: string) {
    if (added) { waiting.current = 0; return setId(added) }
    const now = Date.now(), [latest] = [...seen.current ?? []].filter(([, at]) => now - at < NEAR).sort((a, b) => b[1] - a[1])
    if (latest && latest[0] !== id) setId(latest[0])
    // The first row of a list that was empty.
    else if (!latest && ids.length === 1 && now - since.current < NEAR) setId(ids[0]!)
    else waiting.current = now
  } }
}
