// #1665: a list's saved views, the same in the Admin and on any app's page. It reads and writes through the page's
// PlatformCalls (platform.ts); the server decides which views the person sees, and who may share or delete one.
import { NAVIGATION_SETTINGS, type ListFilter as Filter, type ListLayout } from 'shared'
import { useEffect, useRef, useState } from 'react'
import { buttonClasses } from './Button'
import { inputClasses } from './Field'
import { Writes } from './LookOnly'
import { menuItemClasses } from './Menu'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { useSavedChoice } from './saved-choice'

// #101 Phase 6: saved views + the proactive nudge. A saved view is a named,
// shareable filter set (server-owned rows); the nudge notices the same
// filter set applied 3+ times inside a week and offers to name it — the
// habit becomes an artifact instead of a memory.
const NUDGE_THRESHOLD = 3
const NUDGE_WINDOW_MS = 7 * 86_400_000

/** The topic every read of saved views shares: one saved, shared, starred or deleted in one place redraws the others,
 *  the platform's sidebar included. */
export const SAVED_VIEWS_TOPIC = 'saved-views'
type NavigationSettings = { settings: { starredViews?: unknown } | null }
const NAVIGATION = `/api/user_settings/${NAVIGATION_SETTINGS}`

interface SavedViewRow {
  row_id: string
  label: string
  filters: Filter[]
  shared: boolean
  mine: boolean
  layout?: ListLayout
}

/** Whether the platform refused a read as not this person's to have; a read that merely failed keeps its last answer. */
const refusedAs = (error: unknown, ...statuses: number[]): boolean => statuses.includes((error as { status?: number } | undefined)?.status ?? 0)

/** A few letters standing for a long text: a choice is kept under a short name. */
const shortened = (text: string) => [...text].reduce((sum, letter) => (Math.imul(sum, 31) + letter.codePointAt(0)!) >>> 0, 7).toString(36)

/** The saved views of a Table as chips above its list, and the form that saves the filters on now as one. */
export function SavedViewsBar({
  table,
  filters,
  layout,
  onApply,
  naming,
  onNamingChange,
}: {
  table: string
  /** #1289: the list's View menu asked for a name (Save View…): the bar shows the form. */
  naming: boolean
  onNamingChange: (naming: boolean) => void
  filters: Filter[]
  /** #1259: the list's view now, kept with a view saved from here. */
  layout?: ListLayout
  /** The view's filters, and the view it was saved in (#1259). */
  onApply: (filters: Filter[], layout?: ListLayout) => void
}) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  // Whose habit the offer to save counts. Nothing shows once the sign-in has ended.
  const me = usePlatformRead<{ row_id: string }>('/api/whoami')
  const signedOut = refusedAs(me.error, 401)
  const user = signedOut ? undefined : me.data?.row_id
  const [nudgeGone, setNudgeGone] = useState(false)
  const [applyCount, setApplyCount] = useState(0)
  const [nudgeName, setNudgeName] = useState('')
  const setNaming = onNamingChange
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const [refusal, setRefusal] = useState('')
  // One star saved at a time, whichever view it is on: the stars are saved as one list.
  const [starring, setStarring] = useState(false)

  const views = usePlatformRead<{ views: SavedViewRow[] }>(`/api/saved_views?table=${encodeURIComponent(table)}`, { topics: [SAVED_VIEWS_TOPIC] })

  // Asked with the views, so a star is ready when they show.
  const navigation = usePlatformRead<NavigationSettings>(NAVIGATION)

  const sig = filters.length > 0 ? JSON.stringify(filters) : ''
  const countKey = user ? `fc-filter-count:${user}` : ''
  // "Not now" is the person's answer for these filters, theirs everywhere; how often they were used is this browser's.
  const [declined, decline, known] = useSavedChoice('save-view.declined', false, { per: `${table}|${shortened(sig)}` })

  // A refusal was about a chip: naming a new view leaves it behind.
  useEffect(() => { if (naming) setRefusal('') }, [naming])

  // Another Table, other filters or another person: a name half written was for the ones before.
  const person = useRef<string | undefined>(undefined)
  const [draftOf, setDraftOf] = useState(0)
  useEffect(() => {
    if (signedOut || (user && person.current && user !== person.current)) setDraftOf((n) => n + 1)
    if (user) person.current = user
  }, [signedOut, user])
  useEffect(() => {
    setNudgeGone(false)
    setNaming(false)
    setNudgeName('')
    setSaveError('')
    setRefusal('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, sig, draftOf])

  // Every arrival at a non-empty filter state counts as one application.
  useEffect(() => {
    if (!user || !sig) {
      setApplyCount(0)
      return
    }
    try {
      const store = JSON.parse(localStorage.getItem(countKey) ?? '{}') as Record<
        string,
        { n: number; t: number }
      >
      const k = `${table}|${sig}`
      const rec = store[k] ?? { n: 0, t: 0 }
      const now = Date.now()
      if (now - rec.t > NUDGE_WINDOW_MS) rec.n = 0
      // A re-mount within half a second is the same arrival (StrictMode
      // double-invokes effects in dev), not a second application.
      if (now - rec.t > 500) rec.n += 1
      rec.t = now
      store[k] = rec
      const keys = Object.keys(store)
      if (keys.length > 50) {
        keys.sort((a, b) => store[a].t - store[b].t)
        for (const stale of keys.slice(0, keys.length - 50)) delete store[stale]
      }
      localStorage.setItem(countKey, JSON.stringify(store))
      setApplyCount(rec.n)
    } catch {
      setApplyCount(0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, sig, user])

  if (signedOut) return null
  const list = refusedAs(views.error, 401, 403) ? [] : views.data?.views ?? []

  /** Changes a view; a refusal is shown in the platform's words. */
  async function change(call: Promise<unknown>) {
    setRefusal('')
    try {
      await call
    } catch (error) {
      setRefusal(error instanceof Error ? error.message : "Couldn't change this view. Try again.")
    }
    // After a refusal too: the view may have changed or gone elsewhere.
    await changed(SAVED_VIEWS_TOPIC)
  }

  const matching = list.find((v) => JSON.stringify(v.filters) === sig)
  const showNudge = Boolean(sig && applyCount >= NUDGE_THRESHOLD && !matching && known && !declined && !nudgeGone)
  const showForm = Boolean(sig && (naming || showNudge))

  async function saveView() {
    const label = nudgeName.trim() || `${table} view`
    setSaving(true)
    setSaveError('')
    try {
      await calls.post('/api/saved_views', { table, label, filters, ...(layout ? { layout } : {}) })
      try {
        const store = JSON.parse(localStorage.getItem(countKey) ?? '{}') as Record<string, unknown>
        delete store[`${table}|${sig}`]
        localStorage.setItem(countKey, JSON.stringify(store))
      } catch {
        /* ignore */
      }
      setNudgeGone(true)
      setNaming(false)
      setNudgeName('')
      // Every read of saved views is asked again, a pending first one too: its answer from before the save never hides
      // the new view (#763).
      await changed(SAVED_VIEWS_TOPIC)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Couldn't save this view. Try again.")
    } finally {
      setSaving(false)
    }
  }

  function dismissNudge() {
    decline(true)
    setNudgeGone(true)
  }

  if (list.length === 0 && !showForm && !refusal) return null

  return (
    <div className="mb-3" data-testid="saved-views-bar">
      {list.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-ink-subtle">
            Views
          </span>
          {list.map((v) => {
            const active = JSON.stringify(v.filters) === sig
            return (
              <span
                key={v.row_id}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  active
                    ? 'bg-action text-action-ink'
                    : 'bg-action-tint text-action'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onApply(v.filters, v.layout)}
                  data-testid="saved-view-chip"
                  title={v.mine ? undefined : `shared by its owner`}
                >
                  {/* #1229: no decorative star: ★ now means "in your sidebar" (the toggle). */}
                  {v.label}
                  {v.shared && <span className="ml-1 opacity-70">{v.mine ? '· shared' : '· 👥'}</span>}
                </button>
                {/* #1229: someone else's shared view goes in the sidebar once starred;
                    the person's own views are always there. */}
                <Writes>
                {!v.mine && v.shared && <ViewStar view={v} stored={navigation} saving={starring} onSaving={setStarring} />}
                {v.mine && active && (
                  <button
                    type="button"
                    data-testid="saved-view-share"
                    title={v.shared ? 'Make private' : 'Share with everyone'}
                    onClick={() => void change(calls.post(`/api/saved_views/${encodeURIComponent(v.row_id)}/share`, { shared: !v.shared }))}
                    className="rounded-full px-1 hover:bg-surface/20"
                  >
                    {v.shared ? '🔒' : '👥'}
                  </button>
                )}
                {v.mine && (
                  <button
                    type="button"
                    aria-label={`Delete view ${v.label}`}
                    data-testid="saved-view-delete"
                    onClick={() => void change(calls.delete(`/api/saved_views/${encodeURIComponent(v.row_id)}`))}
                    className="rounded-full px-1 hover:bg-surface/20"
                  >
                    ✕
                  </button>
                )}
                </Writes>
              </span>
            )
          })}
        </div>
      )}
      {refusal && <p role="alert" className="mt-1 text-sm text-negative" data-testid="saved-view-refused">{refusal}</p>}
      {/* #1289: no lone Save view row: the list's View menu starts with Save View…, which opens the form below. */}
      {showForm && (
        <Writes>
        <form
          onSubmit={(event) => { event.preventDefault(); void saveView() }}
          className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-action/40 bg-action-tint px-3 py-2 text-sm"
          data-testid="saved-view-form"
        >
          {showNudge && (
            <span className="text-ink" data-testid="filter-nudge">
              That's <b>{applyCount}×</b> for this filter in a week — save it as a view?
            </span>
          )}
          <label className="flex min-w-0 flex-wrap items-center gap-2 text-ink">
            View name
            <input
              value={nudgeName}
              onChange={(e) => setNudgeName(e.target.value)}
              placeholder={`${table} view`}
              autoFocus={naming}
              data-testid="nudge-name"
              disabled={saving}
              className={inputClasses('w-44 max-w-full')}
            />
          </label>
          <button type="submit" disabled={saving} data-testid="nudge-save" className={buttonClasses({ variant: 'primary' })}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button type="button" disabled={saving} onClick={() => {
            setNaming(false)
            setNudgeName('')
            setSaveError('')
            setNudgeGone(true)
          }} className={buttonClasses()}>
            Cancel
          </button>
          {showNudge && (
            <button type="button" disabled={saving} onClick={dismissNudge} data-testid="nudge-dismiss" className={buttonClasses()}>
              Not now
            </button>
          )}
          {saveError && <p role="alert" data-testid="saved-view-error" className="w-full break-words text-sm text-negative">{saveError}</p>}
        </form>
        </Writes>
      )}
    </div>
  )
}

/** #1229: someone else's shared view goes in the person's sidebar once starred; their own views are always there. */
function ViewStar({ view, stored, saving, onSaving }: {
  view: SavedViewRow
  stored: { data: NavigationSettings | undefined; error: Error | undefined }
  /** A star of the bar is being saved: this one waits, or it would save a list without that one. */
  saving: boolean
  onSaving: (saving: boolean) => void
}) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  // A star changes only once the person's settings have been read: before that, or after a failed read, the stars they
  // have are unknown and a save would overwrite them.
  const known = stored.data !== undefined && !stored.error
  const raw = stored.data?.settings?.starredViews
  const stars = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []
  const starred = stars.includes(view.row_id)
  async function toggle() {
    onSaving(true)
    try {
      // The server merges this into the person's other choices.
      await calls.put(NAVIGATION, { starredViews: starred ? stars.filter((id) => id !== view.row_id) : [...stars, view.row_id] })
    } catch {
      /* the star stays as the server has it, read again below */
    }
    await changed(NAVIGATION, SAVED_VIEWS_TOPIC)
    onSaving(false)
  }
  return (
    <button
      type="button"
      aria-pressed={starred}
      aria-label={starred ? `Remove ${view.label} from the sidebar` : `Add ${view.label} to the sidebar`}
      title={starred ? 'Remove from the sidebar' : 'Add to the sidebar'}
      data-testid="saved-view-star"
      disabled={!known || saving}
      onClick={() => void toggle()}
      className="rounded-full px-1 hover:bg-surface/20"
    >
      {starred ? '★' : '☆'}
    </button>
  )
}

/** Save View… in a list's Views menu: opens the bar's form. */
export function SaveViewItem({ onSelect }: { onSelect: () => void }) {
  return <button type="button" className={menuItemClasses()} data-testid="save-view-open" onClick={onSelect}>Save View…</button>
}

/** Reset to the Table's Default in a list's Views menu, where the person's view differs from it (`listDiffers`). */
export function ResetViewItem({ onSelect }: { onSelect: () => void }) {
  return <button type="button" className={menuItemClasses()} data-testid="reset-table-default" onClick={onSelect}>Reset to the Table's Default</button>
}
