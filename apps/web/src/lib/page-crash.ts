// #1960: a page that stopped working tells the site's own log what failed. The server keeps the kind of error and where
// in the code it was, and drops every other word (apps/server/src/site-version.ts).
import { PAGE_CRASH_PATH, type PageCrash } from 'shared'
import { getToken } from './api'

const told = new WeakSet<object>()

/** `page`: the kind of page, never its address, which names a record. */
export function reportCrash(error: unknown, page: string): void {
  // A boundary may be drawn twice for one error.
  if (typeof error === 'object' && error !== null) {
    if (told.has(error)) return
    told.add(error)
  }
  const { message, stack } = error instanceof Error ? error : new Error(String(error))
  const token = getToken()
  void fetch(PAGE_CRASH_PATH, {
    method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ message, stack: stack ?? '', page } satisfies PageCrash),
  }).catch(() => {})
}
