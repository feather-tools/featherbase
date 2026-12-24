// #1744: a record open inside an app is the app's own page address with the record in its query:
//
//   /repairs/?repair=REP-00214&open_table=Person&open_row=psn_1#view=mine
//
// So a new tab, a reload and a copied link need nothing of their own. The kit's record links write these addresses;
// the platform's bar, on every app's page, opens them (apps/web/src/bar). The rest of the address stays the app's,
// word for word.
export interface OpenRecord { table: string; row: string; full?: boolean }

const TABLE = 'open_table'
const ROW = 'open_row'
const FULL = 'open_full'

/** An address as its path, query and hash. */
function parts(address: string): { path: string; query: string[]; hash: string } {
  const [, path, query = '', hash = ''] = /^([^?#]*)(?:\?([^#]*))?(#.*)?$/s.exec(address)!
  return { path, query: query.split('&').filter(Boolean), hash }
}
/** One piece of a query is ours, read as `openRecordIn` reads it, however it was encoded. */
const ours = (piece: string) => [...new URLSearchParams(piece).keys()].some((key) => [TABLE, ROW, FULL].includes(key))
const whole = (path: string, query: string[], hash: string) => `${path}${query.length ? `?${query.join('&')}` : ''}${hash}`

/** The address without the record open in it. */
export function withoutOpenRecord(address: string): string {
  const { path, query, hash } = parts(address)
  return whole(path, query.filter((piece) => !ours(piece)), hash)
}

/** The address with this record open in it, in place of any other. */
export function withOpenRecord(address: string, { table, row, full }: OpenRecord): string {
  const { path, query, hash } = parts(address)
  return whole(path, [...query.filter((piece) => !ours(piece)),
    `${TABLE}=${encodeURIComponent(table)}`, `${ROW}=${encodeURIComponent(row)}`, ...(full ? [`${FULL}=1`] : [])], hash)
}

/** The record open in an address, or null. */
export function openRecordIn(address: string): OpenRecord | null {
  const query = new URLSearchParams(parts(address).query.join('&'))
  const table = query.get(TABLE), row = query.get(ROW)
  return table && row ? { table, row, full: query.get(FULL) === '1' } : null
}

/** Fired on the window when a page's address was rewritten without the browser saying so (`history.pushState`), so the
 *  record links on it can name the page as it is now. The platform's bar fires it. */
export const ADDRESS_CHANGE_EVENT = 'featherbase:address-change'
