import { useEffect, useRef } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { STARRED_PATH } from 'shared'
import { ChevronDown, ChevronRight, STARS_TOPIC, Star, cx, fmtCount, onPlatformChange, touchRowClasses } from '@featherbase/ui-kit'
import { GROUP_TONE, RAIL_ROW, ROW_IDLE, ROW_SELECTED, TableTile, useSidebarRail } from './SidebarRail'
import { StarredLink } from './StarredLink'
import { useGoTo } from './go-to'
import { useNavigationSettings } from '../lib/nav-settings'
import { useRealtime } from '../lib/realtime'
import { setSidebarDrawerOpen } from '../lib/sidebar-collapsed'
import { starKey, useRefreshStars, useStars } from '../lib/stars'
import { useShownTableLabel } from '../lib/meta'

/** Unfolded, the sidebar lists this many; the Starred page has them all. */
const SHOWN = 8

const plainClick = (e: React.MouseEvent) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)

/**
 * #1650: one row, "Starred", with how many starred records are still to do; it opens the Starred page. Folded until the
 * person unfolds it, which is remembered for them. With nothing starred there is no row. It is on every page, so it is
 * also what keeps the stars fresh: a change to a starred record asks for them again, and no other row's does; a change
 * that names only its Table, made by an app's action (#1689), may be one.
 */
export function SidebarStarred({ only }: { /** Only the records of this app's Tables are counted and listed (#1906). */ only?: string } = {}) {
  const go = useGoTo()
  const rail = useSidebarRail()
  const settings = useNavigationSettings()
  const { data: stars = [] } = useStars()
  const refresh = useRefreshStars()
  const channels = [...new Set(stars.map((s) => `list:${s.table}`))].sort()
  useRealtime(channels, (e) => {
    const rowId = (e.payload as { row_id?: string } | undefined)?.row_id
    if (stars.some((s) => e.channel === `list:${s.table}` && (rowId === undefined || s.row_id === rowId))) refresh()
  })
  // A star changed by the kit's RecordStar, on the app's page this sidebar stands beside (#1683).
  const latest = useRef(refresh)
  latest.current = refresh
  useEffect(() => onPlatformChange((topics) => { if (topics.includes(STARS_TOPIC)) latest.current() }), [])
  const here = useRouterState({ select: (s) => s.location.pathname === STARRED_PATH })
  if (!stars.length) return null

  const toDo = stars.filter((s) => !s.finished && (!only || s.table.startsWith(`${only}.`) || (only === 'featherbase' && !s.table.includes('.'))))
  const open = settings.starredOpen && toDo.length > 0
  const visit = (href: string) => { setSidebarDrawerOpen(false); go(href) }
  const link = {
    href: STARRED_PATH,
    'aria-current': here ? 'page' as const : undefined,
    onClick: (e: React.MouseEvent) => { if (plainClick(e)) { e.preventDefault(); visit(STARRED_PATH) } },
  }
  const icon = (size: number) => <Star aria-hidden size={size} className={`shrink-0 fill-current ${GROUP_TONE.amber}`} />

  if (rail) return (
    <div className="px-2 py-1" data-testid="sidebar-starred">
      <a {...link} className={cx(RAIL_ROW, here ? ROW_SELECTED : ROW_IDLE)}>
        {icon(18)}
        <span className="sr-only">Starred</span>{' '}
        {toDo.length > 0 && <span data-sidebar-count className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-action px-1 text-xs font-bold leading-none text-action-ink">{fmtCount(toDo.length)}</span>}
      </a>
    </div>
  )
  const Fold = open ? ChevronDown : ChevronRight
  return (
    <div className="px-2 pt-3" data-testid="sidebar-starred">
      <div className={cx('flex items-center rounded-md', here ? ROW_SELECTED : ROW_IDLE)}>
        {toDo.length > 0 && (
          <button type="button" aria-expanded={open} aria-label={open ? 'Hide starred records' : 'Show starred records'}
            onClick={() => settings.setStarredOpen(!open)}
            className="grid h-7 w-6 shrink-0 place-items-center rounded-md text-ink-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">
            <Fold aria-hidden size={14} />
          </button>
        )}
        <a {...link} className={touchRowClasses(cx('flex min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 pr-2 text-sm', toDo.length > 0 ? 'pl-0.5' : 'pl-2'))}>
          {icon(14)}
          <span className="min-w-0 flex-1 truncate">Starred</span>{' '}
          {toDo.length > 0 && <span data-sidebar-count className="shrink-0 text-xs tabular-nums text-ink-subtle">{fmtCount(toDo.length)}</span>}
        </a>
      </div>
      {open && (
        <ul>
          {toDo.slice(0, SHOWN).map((s) => (
            <li key={starKey(s)} className="flex items-center gap-2 rounded-md px-2 py-1 pl-4 text-sm hover:bg-border/50">
              <StarTile table={s.table} />
              <StarredLink star={s} onNavigate={visit} className="flex-1 truncate" />
            </li>
          ))}
          {toDo.length > SHOWN && (
            <li><a {...link} aria-current={undefined} className={touchRowClasses(`block rounded-md px-2 py-1 pl-4 text-xs text-ink-muted ${ROW_IDLE}`)}>Show All {fmtCount(toDo.length)}</a></li>
          )}
        </ul>
      )}
    </div>
  )
}

/** The record's Table as its coloured initials, by the name people read. */
function StarTile({ table }: { table: string }) {
  const label = useShownTableLabel(table)
  return <span title={label} className="shrink-0"><TableTile name={label} /></span>
}
