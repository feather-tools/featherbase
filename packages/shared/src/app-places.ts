// #1906: which app a remembered place is of, for a sidebar that shows only the app a person is in. The one answer for what
// was opened lately, for stars, and for how much of each app's past is kept.

/** The app whose Table this is; the platform's own Tables, and those made in Featherbase, are "featherbase". */
export const appOfTable = (table: string): string => (table.includes('.') ? table.slice(0, table.indexOf('.')) : 'featherbase')

/** The app a place is of: an app's record or list wherever it was opened, any other place by its address. `key`:
 *  "row:<Table>/<record>", "list:<Table>" or a page's. */
export function appOfPlace({ key, path }: { key: string; path: string }): string {
  const table = /^(?:row|list):([^/?]+\.[^/?]+)/.exec(key)?.[1]
  return table ? appOfTable(table) : path.split(/[/?#]/)[1] ?? ''
}
