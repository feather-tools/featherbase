import { useEffect } from 'react'
import { PathBar, RecentPaths } from '@featherbase/ui-kit'
import { encodePath, pathPlaces, type NavPath } from '../lib/nav-path'
import { usePageNavigation } from '../lib/navigation'
import { useNavigationSettings } from '../lib/nav-settings'
import { useCompactWalkLabels, useStepLabels } from '../lib/step-labels'
import { SidewaysMenu, WalkControl, useWalk, useWalkKeys } from './SidewaysMenu'
import { walksOwnList } from './RecordNav'

// #910 checklist 11–14: the path bar of a list or row page. Its places are
// named per viewer; Back, Forward and each place move along the path (each a
// browser history entry); Recent paths offers the person's last ten walks,
// remembered in their settings (and in the sidebar's Recently Opened, #1288).
// #1678 (owner's choice B): it shows the places the person has been, so steps
// that only filter one list are one place, and a list only filtered shows no
// bar; the browser's Back still undoes each filter. No Copy link: the address
// has the link.

export function NavPathBar() {
  // Drawn only by the list and row pages, inside their walk's provider.
  const nav = usePageNavigation()!
  const settings = useNavigationSettings()
  const path = nav.path
  const key = encodePath(path)
  const labels = useStepLabels(path.steps)
  // #1343 W1–W4, #1349 item 4: the walk through the last step's list or group, and ↑/↓ for it, even where one
  // step draws no bar (a row peeked over a list).
  const walk = useWalk(path)
  const last = path.at === path.steps.length - 1
  // The record page's own ‹ N of M › walks a list it was opened from (#1678); one walk on screen.
  const pageWalks = walksOwnList(path)
  useWalkKeys(last ? walk : null, nav)
  // Every walk the person takes is remembered as they go.
  useEffect(() => {
    if (settings.ready) settings.remember(path)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, settings.ready])
  const places = pathPlaces(path)
  // #1013: one place is no path, and would only repeat the page's own heading (and, #1678, its filter chips).
  // #1288: remembered walks are reopened from the sidebar's Recently Opened, so nothing shows here.
  if (places.length < 2) return null
  // A place is named by its first step and opened where it was left; the current one is where the person is.
  const here = places.findIndex((p) => p.first <= path.at && path.at <= p.last)
  const open = (i: number) => nav.go(i === here ? path.at : places[i].last)
  return (
    <div className="mb-3">
      <PathBar
        steps={places.map((p) => ({ key: String(p.first), label: labels[p.first] }))}
        current={here}
        onStep={open}
        onBack={() => open(here - 1)}
        onForward={() => open(here + 1)}
        recent={<RecentWalks paths={settings.recent} onPick={nav.open} />}
        // #1282 I1: the other rows of the list the last step came from, on the last step only.
        // #1343 W1: then "‹ 3 of 12 ›" to walk them.
        besideCurrent={last ? <><SidewaysMenu nav={nav} /><WalkControl walk={pageWalks ? null : walk} nav={nav} /></> : undefined}
      />
    </div>
  )
}

/** #1288: the walks' short names for the sidebar's Recently Opened: "Bayside › Section Subcategory". */
export function useSidebarWalkLabels(paths: NavPath[]): string[] {
  return useCompactWalkLabels(paths.map((p) => p.steps.slice(0, p.at + 1)))
}

/** The walks' names, step by step, as the path bar names them: "Category › Sarees › Rows". */
function useWalkLabels(paths: NavPath[]): string[] {
  const walks = paths.map((p) => p.steps.slice(0, p.at + 1))
  const labels = useStepLabels(walks.flat())
  let offset = 0
  return walks.map((steps) => {
    const label = labels.slice(offset, offset + steps.length).join(' › ')
    offset += steps.length
    return label
  })
}

function RecentWalks({ paths, onPick }: { paths: NavPath[]; onPick: (path: NavPath) => void }) {
  const items = useWalkLabels(paths).map((label, i) => ({ key: String(i), label }))
  return <RecentPaths paths={items} onPick={(k) => onPick(paths[Number(k)])} />
}
