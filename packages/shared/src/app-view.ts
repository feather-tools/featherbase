// #1891: what an app's page tells the server about one opening of a view. Each report is the whole story so far, so a
// lost or late one costs nothing: the server keeps the newest (`report`). Times are milliseconds since the opening,
// never the browser's clock, which may be wrong.
export const APP_VIEW_PATH = '/api/app_views'
/** An opening's own id: made by the page, and short enough to stand in a report engine's session name beside a person's. */
export const APP_VIEW_ID = /^[a-z0-9]{12}$/

/** How ready was known: the view said so, or only its frame loaded. */
export const VIEW_READY_BY = ['said_ready', 'loaded'] as const
/** How it ended: the page was closed, reloaded or left; or the person opened something else in the same page. */
export const VIEW_ENDED_BY = ['left', 'moved_on'] as const

export interface AppViewReport {
  app: string
  id: string
  view: string
  /** 1 for the first report of this opening, then 2, and so on. */
  report: number
  /** How long ago the view was opened. */
  age: number
  /** How long it has been on screen. */
  visible: number
  ready?: number
  ready_by?: (typeof VIEW_READY_BY)[number]
  hidden?: number
  returned?: number
  ended?: number
  ended_by?: (typeof VIEW_ENDED_BY)[number]
}
