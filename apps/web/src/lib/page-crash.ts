// #1960: a page that stopped working tells the site's own log what failed. The server keeps the kind of error and where
// in the code it was, and drops every other word (apps/server/src/site-version.ts).
import { PAGE_CRASH_LIMITS, PAGE_CRASH_PATH, type PageCrash } from 'shared'
import { getToken } from './api'

/** The kinds of page told of: what goes on failing is told once. */
const told = new Set<string>()

/** `page`: the kind of page, never its address, which names a record. */
export function reportCrash(error: unknown, page: string): void {
  if (told.has(page)) return
  told.add(page)
  const { message, stack } = error instanceof Error ? error : new Error(String(error))
  const token = getToken()
  void fetch(PAGE_CRASH_PATH, {
    method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ message: message.slice(0, PAGE_CRASH_LIMITS.message), stack: (stack ?? '').slice(0, PAGE_CRASH_LIMITS.stack), page } satisfies PageCrash),
  }).catch(() => {})
}
