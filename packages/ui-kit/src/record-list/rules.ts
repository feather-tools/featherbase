// #1819: what the shared list works out, with no page and no platform: its order, what a search keeps, where the arrows
// go, what opens next, and how it opens. RecordList.tsx draws it.
import type { PageViewSettings, RecordLayout } from 'shared'
import type { ListSort } from '../list-columns'

/** The grouping that is no groups. */
export const NO_GROUPS = 'none'

/** A click on a heading: its first way round, then the other, then the list's own order (null). `newestFirst`: dates
 *  start with the newest. */
export function nextListSort(now: ListSort | null, field: string, newestFirst = false): ListSort | null {
  const first = newestFirst ? 'desc' : 'asc'
  if (now?.field !== field) return { field, dir: first }
  return now.dir === first ? { field, dir: first === 'asc' ? 'desc' : 'asc' } : null
}

/** `words`: what the sorted column says for a row. Nothing there comes last, whichever way round; alike ones keep their
 *  order. */
export function sortRows<R>(rows: R[], dir: ListSort['dir'], words: (row: R) => string | null | undefined): R[] {
  return rows.map((row) => ({ row, key: words(row) ?? '' })).sort((a, b) => (a.key && b.key
    ? a.key.localeCompare(b.key, 'en', { numeric: true, sensitivity: 'base' }) * (dir === 'asc' ? 1 : -1)
    : Number(!a.key) - Number(!b.key))).map(({ row }) => row)
}

/** Every word typed is somewhere in what the list says of a row. */
export function saysAll(typed: string, said: readonly (string | null | undefined)[]): boolean {
  const all = said.filter(Boolean).join(' ').toLocaleLowerCase()
  return typed.toLocaleLowerCase().split(/\s+/).every((word) => all.includes(word))
}

/** The arrow keys: the row above or below, stopping at the ends. */
export const stepFrom = (ids: string[], open: string | null, by: 1 | -1): string | null =>
  ids[Math.max(0, Math.min(ids.length - 1, (open ? ids.indexOf(open) : -1) + by))] ?? null

/** What opens once the open row has left the list: the one after it, else the one before. `before`: the list as it was. */
export function nextToOpen(before: string[], now: string[], open: string | null): string | null {
  if (open && now.includes(open)) return open
  const at = open ? before.indexOf(open) : -1
  if (at < 0) return now[0] ?? null
  return before.slice(at + 1).find((id) => now.includes(id)) ?? before.slice(0, at).reverse().find((id) => now.includes(id)) ?? now[0] ?? null
}

/** Shift-click: every row between the last one picked and this one. */
export function rowsBetween(ids: string[], last: string | null, picked: string): string[] {
  const at = ids.indexOf(picked), from = last ? ids.indexOf(last) : -1
  if (at < 0) return []
  return from < 0 ? [picked] : ids.slice(Math.min(from, at), Math.max(from, at) + 1)
}

/** Two clicks closer together than this, in milliseconds, are two clicks on one thing. */
export const TWO_CLICKS = 450

/** How a list opens, once settled. */
export interface ListOpening {
  layout: RecordLayout
  /** What it is grouped by. */
  group: string
  /** The grouping chosen, where a board had to take another because it always has columns. */
  chosenGroup: string
  sort: ListSort | null
  /** Whether the first row opens beside the list. */
  beside: boolean
  width?: number
  cardsWidth?: number
}

/**
 * The one order a list opens by (#1819): a link to it, then what this person last chose here, then the site's default
 * for the page, then what the app says, then the plain start: a table without groups, its first record beside it. Each
 * setting is settled by itself, so a changed default reaches whoever has not chosen that setting. A layout or grouping
 * the page no longer has is passed over.
 */
export function openingOf({ link, person, site, app }: Partial<Record<'link' | 'person' | 'site' | 'app', PageViewSettings>>,
  may: { layouts: readonly RecordLayout[]; groups: readonly string[] }): ListOpening {
  const first = <K extends keyof PageViewSettings>(key: K, good: (value: NonNullable<PageViewSettings[K]>) => boolean = () => true) =>
    [link, person, site, app].map((source) => source?.[key]).find((value) => value !== undefined && value !== null && good(value))
  const layout = first('layout', (x) => may.layouts.includes(x)) ?? (may.layouts.includes('table') ? 'table' : may.layouts[0] ?? 'table')
  const chosenGroup = first('group', (x) => may.groups.includes(x)) ?? (may.groups.includes(NO_GROUPS) ? NO_GROUPS : may.groups[0] ?? NO_GROUPS)
  const group = layout === 'board' && chosenGroup === NO_GROUPS ? may.groups.find((x) => x !== NO_GROUPS) ?? NO_GROUPS : chosenGroup
  return { layout, group, chosenGroup, sort: first('sort') ?? null, beside: first('beside') ?? true, width: first('width'), cardsWidth: first('cardsWidth') }
}
