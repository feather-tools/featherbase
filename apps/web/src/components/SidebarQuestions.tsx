import { useRouterState } from '@tanstack/react-router'
import { QUESTIONS_AND_NOTES_PATH } from 'shared'
import { COMMENTS_TOPIC, ChevronDown, ChevronRight, MessageCircle, WAITING_QUESTIONS_PATH, cx, fmtCount, questionsAndNotesPath, touchRowClasses, usePlatformChange, usePlatformRead } from '@featherbase/ui-kit'
import { GROUP_TONE, RAIL_ROW, ROW_IDLE, ROW_SELECTED, useSidebarRail } from './SidebarRail'
import { useGoTo } from './go-to'
import { getSessionUser } from '../lib/api'
import { useRemembered } from '../lib/frame-memory'
import { useNavigationSettings } from '../lib/nav-settings'
import { useRealtime } from '../lib/realtime'
import { setSidebarDrawerOpen } from '../lib/sidebar-collapsed'

/** Unfolded, the sidebar lists this many; the page has them all. */
const SHOWN = 8

const plainClick = (e: React.MouseEvent) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)

/**
 * #1654: one row, "Questions And Notes", with how many questions wait for this person's answer; it opens their page.
 * Folded until they unfold it, which is remembered for them, as Starred is. It is on every page, so it is also what
 * keeps comments fresh: a notice to this person, or a question of theirs moving on, reads again whatever shows comments.
 */
export function SidebarQuestions() {
  const go = useGoTo()
  const rail = useSidebarRail()
  const settings = useNavigationSettings()
  const user = getSessionUser()
  const changed = usePlatformChange()
  const waiting = useRemembered('waiting-questions', usePlatformRead<{ count: number }>(WAITING_QUESTIONS_PATH, { topics: [COMMENTS_TOPIC] }).data?.count) ?? 0
  const open = settings.questionsOpen && waiting > 0 && !rail
  const first = usePlatformRead<{ items: { row_id: string; content: string }[] }>(open ? questionsAndNotesPath('to_me', { limit: String(SHOWN) }) : null, { topics: [COMMENTS_TOPIC] }).data
  useRealtime(user ? [`user:${user.row_id}`] : [], (e) => { if (e.event === 'notification' || e.event === 'conversation') void changed(COMMENTS_TOPIC) })
  const here = useRouterState({ select: (s) => s.location.pathname === QUESTIONS_AND_NOTES_PATH })

  const link = (href: string) => ({ href, onClick: (e: React.MouseEvent) => { if (plainClick(e)) { e.preventDefault(); setSidebarDrawerOpen(false); go(href) } } })
  const page = { ...link(QUESTIONS_AND_NOTES_PATH), 'aria-current': here ? 'page' as const : undefined }
  const icon = (size: number) => <MessageCircle aria-hidden size={size} className={`shrink-0 ${GROUP_TONE.violet}`} />

  if (rail) return (
    <div className="px-2 py-1" data-testid="sidebar-questions">
      <a {...page} className={cx(RAIL_ROW, here ? ROW_SELECTED : ROW_IDLE)}>
        {icon(18)}
        <span className="sr-only">Questions And Notes</span>{' '}
        {waiting > 0 && <span data-sidebar-count className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-action px-1 text-xs font-bold leading-none text-action-ink">{fmtCount(waiting)}</span>}
      </a>
    </div>
  )
  const Fold = open ? ChevronDown : ChevronRight
  return (
    <div className="px-2 pt-1" data-testid="sidebar-questions">
      <div className={cx('flex items-center rounded-md', here ? ROW_SELECTED : ROW_IDLE)}>
        {waiting > 0 && (
          <button type="button" aria-expanded={open} aria-label={open ? 'Hide the questions waiting for you' : 'Show the questions waiting for you'}
            onClick={() => settings.setQuestionsOpen(!open)}
            className="grid h-7 w-6 shrink-0 place-items-center rounded-md text-ink-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">
            <Fold aria-hidden size={14} />
          </button>
        )}
        <a {...page} className={touchRowClasses(cx('flex min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 pr-2 text-sm', waiting > 0 ? 'pl-0.5' : 'pl-2'))}>
          {icon(14)}
          <span className="min-w-0 flex-1 truncate">Questions And Notes</span>{' '}
          {waiting > 0 && <span data-sidebar-count className="shrink-0 text-xs tabular-nums text-ink-subtle">{fmtCount(waiting)}</span>}
        </a>
      </div>
      {open && first && (
        <ul>
          {first.items.slice(0, waiting).map((question) => (
            <li key={question.row_id}>
              <a {...link(`${QUESTIONS_AND_NOTES_PATH}#${question.row_id}`)} title={question.content} className={touchRowClasses(`block truncate rounded-md px-2 py-1 pl-8 text-sm ${ROW_IDLE}`)}>{question.content}</a>
            </li>
          ))}
          {waiting > SHOWN && <li><a {...link(QUESTIONS_AND_NOTES_PATH)} className={touchRowClasses(`block rounded-md px-2 py-1 pl-8 text-xs text-ink-muted ${ROW_IDLE}`)}>Show All {fmtCount(waiting)}</a></li>}
        </ul>
      )}
    </div>
  )
}
