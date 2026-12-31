import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { appOfPlace, inAdmin, tableHref } from 'shared'
import { Route } from 'lucide-react'
import { Bell, Bookmark, ChevronDown, ChevronRight, Clock, RecordLink, SAVED_VIEWS_TOPIC, onPlatformChange, touchRowClasses } from '@featherbase/ui-kit'
import { GROUP_TONE, RailFold, RailMenuItem, SIDEBAR_HEADING, TableTile, useSidebarRail } from './SidebarRail'
import { RecentSub } from './RecentSub'
import { useSidebarWalkLabels } from './NavPathBar'
import { useGoTo } from './go-to'
import { useRecentHref } from './OpenInApp'
import { api, getSessionUser } from '../lib/api'
import { ago, displayEntry, frequentActions, recentActions, sharedNames, uniqueByDisplay, type RecentEntry } from '../lib/recents'
import { SIDEBAR_VIEWS_KEY, useNavigationSettings } from '../lib/nav-settings'
import { pathHref } from '../lib/navigation'
import { encodePath, type NavPath } from '../lib/nav-path'
import { useOfferedHistory } from '../lib/navigation-history'
import { EntryLabel, useLiveDestinations, useRowTitle } from '../lib/row-titles'
import { useShownTableLabel } from '../lib/meta'
import { useSavedPageTitle } from '../lib/home-pages'
import { setSidebarDrawerOpen } from '../lib/sidebar-collapsed'
import { useRealtime } from '../lib/realtime'
import { walkShortLabel } from '../lib/step-labels'

// #1385 (slice 2): the platform's sidebar defaults, the same components in the
// Admin's sidebar and in every app's. Recently Opened and Frequent recall the
// person's history (the command bar starts its read; these wait for it), Saved
// Views their own and starred views. Each row opens by address (useGoTo).

/** RT-003: the notification bell at the sidebar's top, with the unread count,
 *  live-updated when a realtime 'notification' event arrives for this person. */
export function NotificationBell() {
  const user = getSessionUser()
  const queryClient = useQueryClient()
  const unread = useQuery({
    queryKey: ['unread-count'],
    queryFn: () => api.get<{ count: number }>('/api/unread_count'),
  })
  useRealtime(user ? [`user:${user.row_id}`] : [], (e) => {
    if (e.event === 'notification')
      void queryClient.invalidateQueries({ queryKey: ['unread-count'] })
  })
  return (
    <div className="relative shrink-0" title="Notifications">
      {/* An indicator, not a control, so it needs no thumb-sized hit area. */}
      <span className="flex size-8 items-center justify-center text-ink-muted" data-testid="notif-bell">
        <Bell aria-hidden size={16} />
        <span className="sr-only">Notifications</span>
      </span>
      {(unread.data?.count ?? 0) > 0 && (
        <span
          className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-negative px-1 text-xs font-semibold text-action-ink"
          data-testid="unread-count"
        >
          {unread.data?.count}
        </span>
      )}
    </div>
  )
}

/** #1253 (style A): a one-line sidebar item: its tile, its name, its detail on the right. */
const SIDEBAR_LINE = 'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm'

/** Recently Opened holds at most this many items, and Frequent this many more. */
const SIDEBAR_RECENT_CAP = 5
const SIDEBAR_FREQUENT_CAP = 2

/** #1288: Recently Opened holds recent pages and records, and the person's remembered walks. */
type SidebarRecentItem =
  | { kind: 'entry'; entry: RecentEntry; at: number }
  | { kind: 'walk'; path: NavPath; label: string; at: number }

/** #101 Phase 2: the sidebar's zero-keystroke recall — Recently Opened, then
 *  Frequent — from the same per-user buffer the command bar reads. Destinations
 *  only (searches stay in the command bar, where they can be re-run). `here`: the app whose sidebar this is. `only`: the
 *  one app whose places are shown (#1906); unsaid, those of every app. */
export function SidebarRecall({ here, only }: { here: string; only?: string }) {
  const user = getSessionUser()
  const go = useGoTo()
  const rail = useSidebarRail()
  const mayOffer = useOfferedHistory(user?.row_id)
  const historyReady = mayOffer !== null
  // #898: the command bar and the sidebar offer only rows that still exist.
  // Those of one app are looked for in all that is remembered: a day in another app does not push them out.
  const mine = (all: (user: string, limit: number) => RecentEntry[], limit: number) =>
    (historyReady && user ? all(user.row_id, only ? Infinity : limit).filter((e) => e.kind !== 'search' && (!only || appOfPlace(e) === only)).slice(0, limit) : [])
  const latest = mine(recentActions, 20), often = mine(frequentActions, 12)
  const remembered = [...latest, ...often]
  const live = useLiveDestinations(remembered)
  const offered = (entries: RecentEntry[]) => entries.filter((e) => mayOffer?.(e.key) && live?.has(e.key))

  const sidebarEntries = uniqueByDisplay(offered(latest)).slice(0, SIDEBAR_RECENT_CAP)
  const sidebarFrequent = uniqueByDisplay([...sidebarEntries, ...offered(often)]).slice(sidebarEntries.length, sidebarEntries.length + SIDEBAR_FREQUENT_CAP)
  // #1288: a remembered walk is one entry among the recent pages and records, in time order, in the same slots.
  const navSettings = useNavigationSettings()
  const walkLabels = useSidebarWalkLabels(navSettings.walks.map((w) => w.path))
  const sidebarRecent: SidebarRecentItem[] = (historyReady && user
    ? [
        ...sidebarEntries.map((entry) => ({ kind: 'entry' as const, entry, at: entry.visits[entry.visits.length - 1] ?? 0 })),
        // A walk is the Admin's.
        ...(only && only !== 'featherbase' ? [] : navSettings.walks).map((walk, i) => ({ kind: 'walk' as const, path: walk.path, label: walkLabels[i], at: walk.at })),
      ].sort((a, b) => b.at - a.at).slice(0, sidebarFrequent.length ? sidebarEntries.length : SIDEBAR_RECENT_CAP)
    : [])
  // #1954: a walk is the Admin's, wherever it is opened from.
  const walkHref = (path: NavPath) => inAdmin(pathHref(path))
  const openWalk = (path: NavPath) => go(walkHref(path))
  // The rail's one menu lists the recents, then Frequent.
  const railRecents: SidebarRecentItem[] = [...sidebarRecent, ...sidebarFrequent.map((entry) => ({ kind: 'entry' as const, entry, at: 0 }))]
  // Two rows of one name (a list under two filters) each say what sets them apart.
  const sharedRecentNames = sharedNames([...sidebarEntries, ...sidebarFrequent])
  const recentHref = useRecentHref()
  const openRecent = (entry: RecentEntry) => go(recentHref(entry))
  const folded = navSettings.recentsFolded

  if (sidebarRecent.length === 0 && sidebarFrequent.length === 0) {
    if (rail || !user) return null
    // Until the server has answered, the room its places will take: the app's own rows below never move under a click.
    const coming = !historyReady || !live ? Math.min(SIDEBAR_RECENT_CAP, recentActions(user.row_id, SIDEBAR_RECENT_CAP).filter((e) => !only || appOfPlace(e) === only).length) : 0
    if (coming && !navSettings.recentsFolded) return <div aria-hidden className="px-2 pt-3" data-testid="sidebar-recents-coming" style={{ height: `${coming * 1.875 + 2.25}rem` }} />
    return only && historyReady ? <p className="px-4 pt-3 text-xs text-ink-subtle" data-testid="sidebar-recents-none">Nothing opened in this app yet</p> : null
  }
  if (rail) return (
    <RailFold label="Recently Opened" icon={Clock} testid="sidebar-recents" tone="slate">
      {(close) => railRecents.map((item) => item.kind === 'walk' ? (
        <RailMenuItem key={`walk:${encodePath(item.path)}`} href={walkHref(item.path)} close={close} onSelect={() => openWalk(item.path)}>
          <span className="truncate" data-testid="sidebar-walk" title={item.label}>{walkShortLabel(item.label)}</span>
        </RailMenuItem>
      ) : (
        <RailMenuItem key={item.entry.key} href={recentHref(item.entry)} close={close} onSelect={() => openRecent(item.entry)}>
          <span className="truncate"><EntryLabel entry={item.entry} /><RecentDiffers entry={item.entry} shared={sharedRecentNames} /></span>
        </RailMenuItem>
      ))}
    </RailFold>
  )
  return (
    <div className="px-2 pt-3" data-testid="sidebar-recents">
      {/* A heading, not a link: small, grey, regular weight (#1253). */}
      <h2 className={SIDEBAR_HEADING} data-testid="sidebar-recents-heading">
        {/* #1906: it stands above the page's own rows, so whoever wants those first folds it to one line. */}
        <button type="button" aria-expanded={!folded} onClick={() => navSettings.setRecentsFolded(!folded)} className="flex w-full items-center gap-1 rounded text-left [font:inherit] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">
          Recently Opened{folded ? <ChevronRight aria-hidden size={12} /> : <ChevronDown aria-hidden size={12} />}
        </button>
      </h2>
      {!folded && sidebarRecent.map((item) => item.kind === 'walk' ? (
        <SidebarWalkRow key={`walk:${encodePath(item.path)}`} label={item.label} at={item.at} href={walkHref(item.path)} onOpen={() => { setSidebarDrawerOpen(false); openWalk(item.path) }} />
      ) : (
        <SidebarRecentRow key={item.entry.key} here={here} entry={item.entry} shared={sharedRecentNames} onOpen={(e) => { setSidebarDrawerOpen(false); openRecent(e) }} />
      ))}
      {!folded && sidebarFrequent.length > 0 && (
        <h2 className="px-2 pb-0.5 pt-2 text-xs text-ink-subtle">
          Frequent
        </h2>
      )}
      {!folded && sidebarFrequent.map((r) => (
        <SidebarRecentRow key={r.key} here={here} entry={r} shared={sharedRecentNames} frequent onOpen={(e) => { setSidebarDrawerOpen(false); openRecent(e) }} />
      ))}
    </div>
  )
}

/** #1288: a remembered walk in Recently Opened: a path mark in the sidebar's muted tone, the walk by its steps'
 *  names, and when it was taken. It opens the whole walk, its path bar and every step with it. */
function SidebarWalkRow({ label, at, href, onOpen }: { label: string; at: number; href: string; onOpen: () => void }) {
  const when = at ? ago(at) : ''
  return (
    <a
      href={href}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
        e.preventDefault()
        onOpen()
      }}
      data-testid="sidebar-walk"
      title={`${label} · opens the whole walk`}
      className={touchRowClasses(`${SIDEBAR_LINE} text-ink hover:bg-border/50`)}
    >
      <span aria-hidden data-testid="walk-tile" className={`grid h-[22px] w-[22px] shrink-0 place-items-center rounded-md bg-current/15 ${GROUP_TONE.slate}`}>
        <Route size={14} />
      </span>
      <span className="min-w-0 flex-1 truncate">{walkShortLabel(label)}</span>
      {when && <span className="shrink-0 text-xs tabular-nums text-ink-subtle">{when}</span>}
    </a>
  )
}

interface SidebarView {
  row_id: string
  table: string
  label: string
  filters: unknown
  mine: boolean
  /** #1259: the view it was saved in. */
  layout?: string
}

/** #1229: "Saved views" — the person's own views on every Table and the shared
 *  ones they starred, each opening its Table's list with the view's filters. A
 *  person with none sees no group. */
export function SidebarSavedViews() {
  const go = useGoTo()
  const onOpen = (href: string) => { setSidebarDrawerOpen(false); go(href) }
  const views = useQuery({
    queryKey: SIDEBAR_VIEWS_KEY,
    queryFn: () => api.get<{ views: SidebarView[] }>('/api/saved_views/sidebar'),
  })
  // A view saved, shared, starred or deleted anywhere in the window is read again here. A read still on its way is
  // cancelled first: its answer from before the change could hide it (Codex review, round 3).
  const queryClient = useQueryClient()
  useEffect(() => onPlatformChange((topics) => {
    if (topics.includes(SAVED_VIEWS_TOPIC))
      void queryClient.cancelQueries({ queryKey: SIDEBAR_VIEWS_KEY }).then(() => queryClient.invalidateQueries({ queryKey: SIDEBAR_VIEWS_KEY }))
  }), [queryClient])
  const list = views.data?.views ?? []
  const rail = useSidebarRail()
  if (list.length === 0) return null
  const hrefOf = (view: SidebarView) => `${tableHref(view.table)}?filters=${encodeURIComponent(JSON.stringify(view.filters))}${view.layout ? `&layout=${view.layout}` : ''}`
  if (rail) return (
    <RailFold label="Saved Views" icon={Bookmark} testid="sidebar-saved-views" tone="amber">
      {(close) => list.map((view) => (
        <RailMenuItem key={view.row_id} href={hrefOf(view)} close={close} onSelect={() => onOpen(hrefOf(view))}>
          <span className="truncate">{view.label}</span>
          <span className="truncate text-xs text-ink-subtle">{view.table}{view.mine ? '' : ' · shared'}</span>
        </RailMenuItem>
      ))}
    </RailFold>
  )
  return (
    <div className="px-2 pt-3" data-testid="sidebar-saved-views">
      <h2 className={SIDEBAR_HEADING}>Saved Views</h2>
      {list.map((view) => {
        const href = hrefOf(view)
        return (
          <a
            key={view.row_id}
            href={href}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
              e.preventDefault()
              onOpen(href)
            }}
            data-testid="sidebar-saved-view"
            // #1253 (style A): one line; the table and who it is shared with live in the tooltip.
            title={`${view.table} table${view.mine ? '' : ' · Shared with you'}`}
            className={touchRowClasses(`${SIDEBAR_LINE} text-ink hover:bg-border/50`)}
          >
            <TableTile name={view.table} />
            <span className="min-w-0 flex-1 truncate">{view.label}</span>
          </a>
        )
      })}
    </div>
  )
}

/** Whether this entry shares its name with another and has something of its own to say. */
function differs(entry: RecentEntry, shared: Set<string>): boolean {
  const shown = displayEntry(entry)
  return !shown.row && Boolean(shown.sub) && shared.has(shown.label)
}

/** " · Site = Head Office" after a recent entry whose name another one shares
 *  (the rail's menu, which has no tile to name the Table). */
function RecentDiffers({ entry, shared }: { entry: RecentEntry; shared: Set<string> }) {
  if (!differs(entry, shared)) return null
  return <span className="text-ink-subtle" data-testid="recent-differs">{'\u00a0· '}<RecentSub entry={entry} /></span>
}

// #101 Phase 2: one sidebar recall row — label over sub-label, truncated to
// the rail's width. A Frequent row shows its count and no star: a star means the
// person starred the record (#1650).
//
// It is an anchor, not a button, and that is a correctness fix rather than a
// style choice (#228). Every sidebar row is a *destination* — the searches
// that merely refill the command bar are filtered out before they get here —
// so `link` is the honest role, and it buys real href behaviour
// (middle-click, open-in-new-tab) for free. As a button it also sat in the
// same role/name space as the page's own buttons, and its name is whatever
// row the operator last visited: a chip reading "Checklist Run — checklist"
// collided with the import wizard's Check button and broke an unrelated
// journey depending only on which spec had run before it. A link cannot
// collide with a button however the trail is worded.
function SidebarRecentRow({
  here,
  entry,
  shared,
  frequent,
  onOpen,
}: {
  here: string
  entry: RecentEntry
  shared: Set<string>
  frequent?: boolean
  onOpen: (entry: RecentEntry) => void
}) {
  const shown = displayEntry(entry)
  // #1253 (Siraj's style A): one line. The table's tile and the row's name; the
  // time (Recently Opened) or the count (Frequent) on the right; the table in the tooltip.
  // A row's Table comes from its key (row:<Table>/<id>); a list or a page is its own name.
  const tableName = shown.row?.table ?? (entry.key.startsWith('row:') ? entry.key.slice(4, entry.key.indexOf('/')) : shown.label)
  // #1241: a row's or a list's Table by its label (a page is its own title).
  const ofTable = Boolean(shown.row) || entry.key.startsWith('row:') || shown.kind === 'list'
  // #1410: a runtime page is its title, in the tile and the tooltip as in the row.
  const pageTitle = useSavedPageTitle(shown.page)
  const label = useShownTableLabel(tableName, ofTable)
  const table = pageTitle ?? label
  // A filtered list says its filter in the tooltip (the second line it had before).
  const what = !shown.row && shown.sub ? `${table} · ${shown.sub}` : table
  const last = entry.visits[entry.visits.length - 1] ?? 0
  const when = ago(last)
  const recentHref = useRecentHref()
  const elsewhere = entry.key.startsWith('page:/') && appOfPlace(entry) !== here ? shown.sub : undefined
  const meta = frequent ? `${entry.visits.length}×` : when
  const title = frequent
    ? `${what} · opened ${entry.visits.length} times`
    : `${what} · opened ${when === 'now' ? 'just now' : `${when} ago`}`
  return (
    <a
      href={recentHref(entry)}
      onClick={(e) => {
        // Let the browser handle the modified clicks it handles better.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
        e.preventDefault()
        onOpen(entry)
      }}
      data-testid={frequent ? 'sidebar-frequent' : 'sidebar-recent'}
      title={title}
      className={touchRowClasses(`${SIDEBAR_LINE} text-ink hover:bg-border/50`)}
    >
      <TableTile name={table} />
      {/* A row whose name another shares reads as what sets it apart (one-app-chrome, 17-Nov):
          the tile names the Table, the tooltip says it all. */}
      <span className="min-w-0 flex-1 truncate">
        {differs(entry, shared)
          ? <span data-testid="recent-differs"><RecentSub entry={entry} /></span>
          : shown.row ? <RecentRecord table={shown.row.table} rowId={shown.row.rowId} name={shown.row.name} /> : <EntryLabel entry={entry} />}
      </span>
      {/* #1906: a page of another app says whose it is: two apps may each have an Inbox. */}
      {elsewhere && <span className="max-w-20 shrink-0 truncate text-xs text-ink-subtle" data-testid="recent-app">{elsewhere}</span>}
      <span className="shrink-0 text-xs tabular-nums text-ink-subtle">{meta}</span>
    </a>
  )
}


/** A remembered record, inside its row's link (CLAUDE.md § UI rules: every record shown is a RecordLink).
 *  The sidebar offers only rows the server still titles for this reader (#898), so the title is there. */
function RecentRecord({ table, rowId, name }: { table: string; rowId: string; name?: string }) {
  return <RecordLink inLink table={table} rowId={rowId} name={useRowTitle(table, rowId) ?? name} />
}
