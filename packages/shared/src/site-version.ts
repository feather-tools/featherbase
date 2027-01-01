// #1960: how a page finds out that the site was updated while it was open, or is being updated now.

/** On an answer: `updated`, this page is from before an update, so it was refused; `updating`, the new version is in
 *  place and the server that runs it does not answer yet. */
export const SITE_HEADER = 'X-Featherbase-Site'
export type SiteState = 'updated' | 'updating'

/** What the site is now, for a page to compare itself with. */
export const SITE_VERSION_PATH = '/api/site_version'
export interface SiteVersion {
  /** The files a page opened now loads, each named by its content; null where the web app is not built (development). */
  files: { admin: string | null; bar: string | null; modules: string | null }
  /** Each app that is on, as `name@version`. */
  apps: string[]
  /** An app's new version is in place, and this server still runs the one before. */
  updating: boolean
}

/** Where a page that stopped working says what failed. */
export const PAGE_CRASH_PATH = '/api/page_crash'
/** The longest a page sends of each. */
export const PAGE_CRASH_LIMITS = { message: 500, stack: 4000 }
export interface PageCrash {
  message: string
  stack: string
  /** The page by its kind (`/featherbase/admin/table/$table/$name`), never the address, which names the record. */
  page: string
}
