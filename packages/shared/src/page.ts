// A page (ADR 0034): a React component saved at run time and drawn inside Featherbase, with nothing deployed. It
// imports what an app's page imports, so the same file builds unchanged in an app's folder.

export const PAGE_STATUSES = ['Draft', 'Published'] as const
export type PageStatus = (typeof PAGE_STATUSES)[number]
/** A page's name is its address: lower-case words joined by hyphens. */
export const PAGE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
export const pageHref = (name: string) => `/featherbase/admin/page/${encodeURIComponent(name)}`
/** The empty document every page is drawn in, with the platform's modules and look. */
export const PAGE_FRAME = '/featherbase/page-frame'
/** What the frame posts to the shell once it can take a page. The shell answers with a port. */
export const PAGE_READY = 'featherbase-page-ready'

/** The pieces of the platform's list, each of which a page may take off (`without`). */
export const LIST_PIECES = ['bulk', 'views', 'search', 'filters', 'add-filter', 'quick-filter', 'status', 'total', 'pager'] as const
export type ListPiece = (typeof LIST_PIECES)[number]

/** Text replacements on a page, each found exactly once: how an agent changes a page without sending it all again. */
export interface PageEdit { old_text: string; new_text: string }
export function editPageSource(source: string, edits: PageEdit[]): string {
  return edits.reduce((held, { old_text, new_text }, i) => {
    const times = old_text ? held.split(old_text).length - 1 : 0
    if (times !== 1) throw new Error(`Edit ${i + 1}: the text to replace is ${times ? `in the page ${times} times` : 'not in the page'}. Give enough of the text around it to find it once`)
    return held.replace(old_text, () => new_text)
  }, source)
}

// #1757: an app made inside Featherbase.

/** An app's name is its address: lower-case letters, digits and underscores, as an installed app's is. */
export const MADE_APP_NAME = /^[a-z][a-z0-9_]{0,30}$/
export const MADE_APP_ROOT = '/featherbase/app'
export const madeAppHref = (name: string) => `${MADE_APP_ROOT}/${name}`
export const MADE_APP_OPEN_TO = ['Builders', 'Everyone'] as const
/** One thing in an app's sidebar: a page or a Table, by its name, under the label the builder gave it. */
export interface MadeAppItem { kind: 'Page' | 'Table'; name: string; label?: string }
/** An item as the person looking gets it: its label, and where it opens inside the app. */
export interface MadeAppLink extends MadeAppItem { label: string; href: string; draft?: boolean }
export interface MadeApp {
  name: string
  title: string
  description: string | null
  open_to: (typeof MADE_APP_OPEN_TO)[number]
  /** This person may change the app. */
  builds: boolean
  /** What this person may open, in the builder's order. */
  sidebar: MadeAppLink[]
  /** For someone who may build: every item, as it is saved. */
  items?: MadeAppItem[]
  updated_at: string
}
/** A name for a title: "Shop Planning" -> "shop_planning" (an app) or "shop-planning" (a page). */
export const nameFromTitle = (title: string, join: '_' | '-') =>
  title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, join).replace(new RegExp(`^[${join}0-9]+|${join}+$`, 'g'), '').slice(0, 30)
