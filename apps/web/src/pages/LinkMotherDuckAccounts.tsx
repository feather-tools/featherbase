import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Notice, PageHeader, Segmented, StatusPill, cardClasses, cx, fmtCount } from '@featherbase/ui-kit'
import { adminPageTitle } from 'shared'
import { api } from '../lib/api'
import { MotherDuckChanges, type MotherDuckChange } from '../components/MotherDuckChanges'
import { MotherDuckReview, chipOf, statusOf, type Account, type Decided } from '../components/MotherDuckReview'

// #1396, #1922: MotherDuck Accounts › Link to people. A queue of logins, and the one being reviewed beside it: who it may
// belong to, what speaks against each, and what is decided (MotherDuckReview). The sync then closes the login's ticket, on
// its daily run or at once with Close their tickets now.

const TABLE = 'MotherDuck Account'
type View = 'open' | 'linked' | 'outside' | 'service' | 'changes'
const KEY = ['motherduck-linking'] as const
const viewOf = (a: Account): View => (a.service_account ? 'service' : a.person ? 'linked' : a.outside_kind ? 'outside' : 'open')
const NONE: Record<View, string> = { open: 'Every login a person uses is reviewed.', linked: 'None.', outside: 'None.', service: 'None.', changes: '' }
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/** `account`: open on this account (a review ticket's "Link in Featherbase" passes it). */
export function LinkMotherDuckAccounts({ account }: { account?: string } = {}) {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: KEY, queryFn: () => api.get<{ accounts: Account[]; changes: MotherDuckChange[] }>('/api/motherduck_accounts/linking') })
  const [view, setView] = useState<View>('open')
  const [chosen, setChosen] = useState<string | undefined>(undefined)
  // What was last decided here, so that a slip is seen and can be opened again.
  const [last, setLast] = useState<{ account: Account; words: string } | null>(null)
  const opened = useRef(false)
  // Something picked or written on the login that is open: the arrow keys leave it alone until it is saved.
  const touched = useRef(false), [decisions, setDecisions] = useState(0)

  const all = list.data?.accounts ?? [], changes = list.data?.changes ?? []
  const counts = { open: 0, linked: 0, outside: 0, service: 0 }
  for (const a of all) counts[viewOf(a) as keyof typeof counts]++
  const shown = all.filter((a) => viewOf(a) === view)
  const at = Math.max(0, shown.findIndex((a) => a.row_id === chosen))
  const current = shown[at]
  const reread = () => qc.invalidateQueries({ queryKey: KEY })
  const open = (a: Account) => { setView(viewOf(a)); setChosen(a.row_id) }

  // Once, when the list arrives: go to the asked-for account, on its own tab.
  useEffect(() => {
    if (opened.current || !list.data || !account) return
    opened.current = true
    const found = list.data.accounts.find((a) => a.row_id === account)
    if (found) open(found)
  }, [list.data, account])

  const sync = useMutation({ mutationFn: () => api.post('/api/motherduck_accounts/sync', {}) })
  const move = (by: 1 | -1) => setChosen(shown[Math.min(Math.max(at + by, 0), shown.length - 1)]?.row_id)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (view === 'changes' || touched.current || typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      const by = e.key === 'ArrowDown' || e.key === 'j' ? 1 : e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0
      if (by) { e.preventDefault(); move(by) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const decided = async (a: Account, to: Decided) => {
    // The next one in the queue, not the first again; said once the list has it, so that it can be opened where it now is.
    const next = shown[at + 1]?.row_id ?? shown[at - 1]?.row_id
    await reread()
    setDecisions((n) => n + 1)
    setChosen(next)
    setLast({ account: a, words: to.person ? `is linked to ${to.words}` : to.outside_kind ? `will not be linked: ${to.words}` : 'is back under To Review' })
  }

  return (
    <div data-testid="link-motherduck-accounts" className="mx-auto flex max-w-7xl flex-col gap-4 p-6">
      <PageHeader
        breadcrumb={<><Link to="/featherbase/admin" className="hover:text-ink">Home</Link>{' / '}
          <Link to="/featherbase/admin/table/$table" params={{ table: TABLE }} search={{ filters: undefined }} className="hover:text-ink">MotherDuck Accounts</Link>{' / Link to people'}</>}
        title={adminPageTitle('link-motherduck-accounts')}
        count={list.data && <span>{fmtCount(counts.open)} to review</span>}
        actions={<Button variant="secondary" disabled={sync.isPending} onClick={() => sync.mutate()}>Close their tickets now</Button>}
        status={<>Once a login is linked, or marked Don’t Link, the sync closes its ticket on its daily run, or now with Close their tickets now.
          {sync.isSuccess && <span data-testid="md-sync-queued" className="ml-1 text-positive">The sync is queued; see Jobs for its run.</span>}</>}
      />
      <span data-testid="md-filters">
        <Segmented label="Accounts" value={view} onChange={(to) => { setView(to); setChosen(undefined) }} options={[
          { value: 'open', label: `To Review · ${fmtCount(counts.open)}` },
          { value: 'linked', label: `Linked · ${fmtCount(counts.linked)}` },
          { value: 'outside', label: `Not Linked · ${fmtCount(counts.outside)}` },
          { value: 'service', label: `Service Accounts · ${fmtCount(counts.service)}` },
          { value: 'changes', label: `Needs a reason · ${fmtCount(changes.length)}` },
        ]} />
      </span>
      {list.isError && <Notice tone="negative">The accounts could not be read.</Notice>}
      {last && view !== 'changes' && (
        <div role="status" data-testid="md-decided" className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-positive-tint px-4 py-2 text-sm text-positive">
          <span><b className="font-medium">{last.account.username}</b> {last.words}</span>
          <Button variant="quiet" onClick={() => { const now = all.find((a) => a.row_id === last.account.row_id); if (now) open(now) }}>Open It Again</Button>
        </div>
      )}
      {view === 'changes' && list.data && <MotherDuckChanges changes={changes} onSaved={() => void reread()} />}
      {view !== 'changes' && list.data && !shown.length && <p className="text-sm text-ink-muted">{NONE[view]}</p>}
      {view !== 'changes' && current && (
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <ul aria-label="Logins" className="flex max-h-[40rem] w-full shrink-0 flex-col gap-2 overflow-y-auto lg:w-60">
            {shown.map((a) => {
              const chip = chipOf(a), status = a.outside_kind && !a.service_account ? statusOf(a) : null, here = a === current
              return (
                <li key={a.row_id}>
                  <button type="button" data-testid="md-account" data-account={a.row_id} data-username={a.username} aria-current={here || undefined} onClick={() => setChosen(a.row_id)}
                    className={cx(cardClasses('flex w-full flex-col items-start gap-1 p-3 text-left text-sm hover:bg-hover'), here && 'outline-2 -outline-offset-2 outline-action')}>
                    <span className="font-medium text-ink wrap-anywhere">{a.username}</span>
                    <span className="text-xs text-ink-muted wrap-anywhere">{a.person ? a.person.name : a.outside_kind ?? a.full_name ?? a.email}</span>
                    {status && <StatusPill tone={status.tone}>{status.words}</StatusPill>}
                    {chip && <StatusPill tone={chip.tone}>{chip.words}</StatusPill>}
                  </button>
                </li>
              )
            })}
          </ul>
          <MotherDuckReview key={`${current.row_id}/${decisions}`} account={current} onTouched={(now) => { touched.current = now }} onDecided={(to) => void decided(current, to)} onSkip={view === 'open' && shown.length > 1 ? () => setChosen(shown[(at + 1) % shown.length]!.row_id) : undefined} />
        </div>
      )}
    </div>
  )
}
