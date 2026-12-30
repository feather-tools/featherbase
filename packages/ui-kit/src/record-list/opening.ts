// #1819: how one page's list opens, from its four sources (rules.ts, openingOf), and what this person chooses there.
import { useMemo } from 'react'
import { PLATFORM_CHOICES, pageViewSettingsSchema, type PageViewSettings, type RecordLayout, type TableViewDefault } from 'shared'
import type { ListSort } from '../list-columns'
import { whosePage } from '../platform'
import { useOpeningAnswer, useSavedChoice } from '../saved-choice'
import { openingOf } from './rules'

const optional = (key: keyof PageViewSettings) => (value: unknown) => pageViewSettingsSchema.shape[key].safeParse(value).success

/** Where the site's default for one page of an app is read. In the Admin a Table's own default stands (#1282), which its
 *  list reads itself. */
export const pageDefaultPath = (table: string, page: string) => `/api/table_view_default/${encodeURIComponent(table)}?page=${encodeURIComponent(page)}`

export function useOpening({ name, table, link, start, besideFor = name, layouts, groups }: {
  name: string; table?: string; link: PageViewSettings; start?: PageViewSettings; besideFor?: string; layouts: readonly RecordLayout[]; groups: string[]
}) {
  const [layout, setLayout] = useSavedChoice<RecordLayout | undefined>('list.layout', undefined, { per: name, valid: optional('layout') })
  const [group, setGroup] = useSavedChoice<string | undefined>('list.group', undefined, { per: name, valid: optional('group') })
  const [sort, setSort] = useSavedChoice<ListSort | undefined>('list.sort', undefined, { per: name, valid: optional('sort') })
  const [starredFirst, setStarredFirst] = useSavedChoice<boolean | undefined>('list.starredFirst', undefined, { per: name, valid: optional('starredFirst') })
  const [beside, setBeside, chosenIn] = useSavedChoice<boolean | undefined>('list.beside', undefined, { per: besideFor, valid: optional('beside') })
  const [width, setWidth] = useSavedChoice<number | undefined>('list.width', undefined, { per: name, valid: optional('width') })
  const [cardsWidth, setCardsWidth] = useSavedChoice<number | undefined>('list.cardsWidth', undefined, { per: name, valid: optional('cardsWidth') })
  const { app } = whosePage()
  const [site, siteIn] = useOpeningAnswer<{ default: TableViewDefault<PageViewSettings> | null }>(table && app && app !== PLATFORM_CHOICES ? pageDefaultPath(table, `${app}:${name}`) : null)
  const person: PageViewSettings = { layout, group, sort, starredFirst, beside, width, cardsWidth }
  const may = useMemo(() => ({ layouts, groups }), [layouts.join(), groups.join()])
  const rest = { site: site?.default?.settings, app: start }
  return {
    /** Whether it is settled that a record is open beside the list or not, by the person's choice and the site's default:
     *  what a page does by itself, opening its first record, waits for that, and is not done once the person has begun. */
    settled: chosenIn && siteIn,
    now: openingOf({ link, person, ...rest }, may),
    /** How the page opens for whoever has chosen nothing: what its address need not say. */
    ordinary: openingOf(rest, may),
    chosen: Object.values(person).some((value) => value !== undefined),
    setLayout, setGroup, setSort, setStarredFirst, setBeside, setWidth, setCardsWidth,
    toDefault() { for (const set of [setLayout, setGroup, setSort, setStarredFirst, setBeside, setWidth, setCardsWidth]) set(null) },
  }
}
export type Opening = ReturnType<typeof useOpening>
