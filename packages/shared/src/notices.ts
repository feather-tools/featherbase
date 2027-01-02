import type { PersonLabel } from './person-label'

/** How many notices are shown at first, how many more Show Earlier adds, and the most the platform gives. */
export const NOTICES_AT_ONCE = 50, NOTICES_MOST = 1000

/** #1669: one notice in the bell, ready to draw: the server has decided the words, and whether what it is about opens. */
export interface Notice {
  id: string
  /** When, as an ISO time. */
  at: string
  read: boolean
  /** Someone asks the reader something, and waits. */
  asks: boolean
  /** A person or a service account by `id`; an app or Featherbase itself by its name alone. `tester`: who did it,
   *  acting as that person. */
  from: { id?: string; name: string; can_open?: boolean; label?: PersonLabel; tester?: { id: string; name: string; can_open: boolean } }
  /** Two strings: what it is about stands between them. One: it follows the words and `more`. */
  words: [string] | [string, string]
  more: string | null
  /** Null where there is nothing to open. A page without an `href` is one this person can't open. */
  link: { record: { table: string; row_id: string; title: string } } | { page: { label: string; href: string | null } } | null
}

export interface Notices {
  /** Newest first. */
  notices: Notice[]
  unread: number
  /** Whether there are older ones than these. */
  earlier: boolean
  /** False while viewing or acting as someone: the list is theirs to mark, nobody else's. */
  may_mark: boolean
}
