import { cx } from '@featherbase/ui-kit'
import { SidebarRecall } from './SidebarDefaults'
import { useSidebarRail } from './SidebarRail'
import { SidebarStarred } from './SidebarStarred'
import { getSessionUser } from '../lib/api'
import { useNavigationSettings } from '../lib/nav-settings'
import { useOfferedHistory } from '../lib/navigation-history'
import { recentActions } from '../lib/recents'
import { useStars } from '../lib/stars'

/** The Admin, among the apps: its pages are under this address. */
export const ADMIN_APP = 'featherbase'

const SCOPES = [['all', 'All Apps', 'From every app you use'], ['app', 'This App', 'Only from the app you are in']] as const

/**
 * #1906: the top of every sidebar, the same in the Admin and in every app: what this person starred, opened lately and
 * opens often. It covers every app they use, or only the one they are in, whichever they chose last, on any page.
 * `app`: the app whose sidebar this is; the Admin's and the account pages' have none.
 */
export function SidebarPersonal({ app = ADMIN_APP }: { app?: string }) {
  const rail = useSidebarRail()
  const { recallIn, setRecallIn } = useNavigationSettings()
  const user = getSessionUser()
  const { data: stars = [] } = useStars()
  // Drawn again when the history comes, or a place is added to it.
  useOfferedHistory(user?.row_id)
  const only = recallIn === 'app' ? app : undefined
  // Somebody new has nothing here to choose between.
  const something = stars.length > 0 || Boolean(user && recentActions(user.row_id, 1).length)
  return (
    <div className={cx('shrink-0', !rail && something && 'pb-2')} data-testid="sidebar-personal">
      {!rail && something && (
        <div role="group" aria-label="Starred and recent from" className="mx-2 mt-2 flex rounded-md bg-border/40 p-0.5 text-xs">
          {SCOPES.map(([value, label, title]) => (
            <button key={value} type="button" title={title} aria-pressed={recallIn === value} onClick={() => setRecallIn(value)}
              className={cx('min-h-6 flex-1 rounded-[5px] px-2 focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:min-h-control', recallIn === value ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-muted hover:text-ink')}>
              {label}
            </button>
          ))}
        </div>
      )}
      <SidebarStarred only={only} />
      <SidebarRecall here={app} only={only} />
    </div>
  )
}
