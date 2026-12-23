// What a page in its frame and the shell around it tell each other, over one MessagePort. The page reads and saves by
// itself, with the person's own sign-in; this is only for what the shell does around it.

export interface PageOpening {
  /** The page's component, compiled by the server (apps/server/src/page-code.ts). */
  code: string
  title: string
  /** The query string of the page's address in the shell: where its lists keep their filters and the page its choices. */
  search: string
  theme: 'light' | 'dark'
}

export type FromFrame =
  | { say: 'search'; search: string }
  | { say: 'open'; href: string; newTab: boolean }
  | { say: 'problem'; message: string }

export type FromShell =
  | { say: 'page'; page: PageOpening }
  | { say: 'theme'; theme: 'light' | 'dark' }
