// #1819: how one page's list opens, from its four sources (rules.ts, openingOf), and what this person chooses there.
import { useMemo } from 'react'
import { PLATFORM_CHOICES, pageViewSettingsSchema, type PageViewSettings, type RecordLayout, type TableViewDefault } from 'shared'
import type { ListSort } from '../list-columns'
import { whosePage } from '../platform'
import { useOpeningAnswer, useSavedChoice } from '../saved-choice'
import { openingOf } from './rules'

/** One of the settings as this person last chose it on this list; one the platform no longer has is passed over. */
const useChosen = <K extends keyof PageViewSettings>(key: K, per: string) =>
  useSavedChoice<PageViewSettings[K] | undefined>(`list.${key}`, undefined, { per, valid: (value: unknown) => pageViewSettingsSchema.shape[key].safeParse(value).success })

/** Where the site's default for one page of an app is read. In the Admin a Table's own default stands (#1282), which its
 *  list reads itself. */
export const pageDefaultPath = (table: string, page: string) => `/api/table_view_default/${encodeURIComponent(table)}?page=${encodeURIComponent(page)}`

export function useOpening({ name, table, link, start, besideFor = name, layouts, groups }: {
  name: string; table?: string; link: PageViewSettings; start?: PageViewSettings; besideFor?: string; layouts: readonly RecordLayout[]; groups: string[]
}) {
  // One line for each thing a person chooses on a list: what is saved, and all else about it, goes by these.
  const layout = useChosen('layout', name), group = useChosen('group', name), sort = useChosen('sort', name), starredFirst = useChosen('starredFirst', name)
  const beside = useChosen('beside', besideFor), width = useChosen('width', name), cardsWidth = useChosen('cardsWidth', name)
  const all = { layout, group, sort, starredFirst, beside, width, cardsWidth }
  const { app } = whosePage()
  const [site, siteIn] = useOpeningAnswer<{ default: TableViewDefault<PageViewSettings> | null }>(table && app && app !== PLATFORM_CHOICES ? pageDefaultPath(table, `${app}:${name}`) : null)
  const person: PageViewSettings = Object.fromEntries(Object.entries(all).map(([key, [value]]) => [key, value]))
  const may = useMemo(() => ({ layouts, groups }), [layouts.join(), groups.join()])
  const rest = { site: site?.default?.settings, app: start }
  return {
    /** Whether it is settled that a record is open beside the list or not, by the person's choice and the site's default:
     *  what a page does by itself, opening its first record, waits for that, and is not done once the person has begun. */
    settled: beside[2] && siteIn,
    now: openingOf({ link, person, ...rest }, may),
    /** How the page opens for whoever has chosen nothing: what its address need not say. */
    ordinary: openingOf(rest, may),
    chosen: Object.values(person).some((value) => value !== undefined),
    setLayout: layout[1], setGroup: group[1], setSort: sort[1], setStarredFirst: starredFirst[1], setBeside: beside[1], setWidth: width[1], setCardsWidth: cardsWidth[1],
    toDefault() { for (const [, choose] of Object.values(all)) choose(null) },
  }
}
export type Opening = ReturnType<typeof useOpening>
