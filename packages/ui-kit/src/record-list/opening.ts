// #1819: how one page's list opens, from its four sources (rules.ts, openingOf), and what this person chooses there.
import { useMemo } from 'react'
import { PLATFORM_CHOICES, pageViewSettingsSchema, type PageViewSettings, type RecordLayout, type TableViewDefault } from 'shared'
import type { ListSort } from '../list-columns'
import { usePlatformRead, whosePage } from '../platform'
import { useSavedChoice } from '../saved-choice'
import { openingOf } from './rules'

const optional = (key: keyof PageViewSettings) => (value: unknown) => pageViewSettingsSchema.shape[key].safeParse(value).success

/** Where the site's default for one page of an app is read. In the Admin a Table's own default stands (#1282), which its
 *  list reads itself. */
export const pageDefaultPath = (table: string, page: string) => `/api/table_view_default/${encodeURIComponent(table)}?page=${encodeURIComponent(page)}`

export function useOpening({ name, table, link, start, besideFor = name, layouts, groups }: {
  name: string; table: string; link: PageViewSettings; start?: PageViewSettings; besideFor?: string; layouts: readonly RecordLayout[]; groups: string[]
}) {
  const [layout, setLayout, known] = useSavedChoice<RecordLayout | undefined>('list.layout', undefined, { per: name, valid: optional('layout') })
  const [group, setGroup] = useSavedChoice<string | undefined>('list.group', undefined, { per: name, valid: optional('group') })
  const [sort, setSort] = useSavedChoice<ListSort | undefined>('list.sort', undefined, { per: name, valid: optional('sort') })
  const [beside, setBeside] = useSavedChoice<boolean | undefined>('list.beside', undefined, { per: besideFor, valid: optional('beside') })
  const [width, setWidth] = useSavedChoice<number | undefined>('list.width', undefined, { per: name, valid: optional('width') })
  const [cardsWidth, setCardsWidth] = useSavedChoice<number | undefined>('list.cardsWidth', undefined, { per: name, valid: optional('cardsWidth') })
  const { app } = whosePage()
  const site = usePlatformRead<{ default: TableViewDefault<PageViewSettings> | null }>(app && app !== PLATFORM_CHOICES ? pageDefaultPath(table, `${app}:${name}`) : null)
  const person: PageViewSettings = { layout, group, sort, beside, width, cardsWidth }
  const may = useMemo(() => ({ layouts, groups }), [layouts.join(), groups.join()])
  const rest = { site: site.data?.default?.settings, app: start }
  return {
    /** Whether both the person's choices and the site's default are in, so that a list does not open one way and turn. */
    known: known && !(site.loading && !site.data && !site.error),
    now: openingOf({ link, person, ...rest }, may),
    /** How the page opens for whoever has chosen nothing: what its address need not say. */
    ordinary: openingOf(rest, may),
    chosen: Object.values(person).some((value) => value !== undefined),
    setLayout, setGroup, setSort, setBeside, setWidth, setCardsWidth,
    toDefault() { for (const set of [setLayout, setGroup, setSort, setBeside, setWidth, setCardsWidth]) set(null) },
  }
}
export type Opening = ReturnType<typeof useOpening>
