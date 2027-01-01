import { useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button, ChangeSaid, ChoiceMenu, CircleCheck, ConfirmDialog, IconButton, Notice, RecordLink, RecordList, Segmented, anchorOf, buttonClasses, fmtDate, groupedBy, noGroups, useChanges, useToast,
  type Anchor, type ListAt, type ListHeader, type ListPlace,
} from '@featherbase/ui-kit'
import { OUTSIDE_KINDS, type OutsideKind } from 'shared'
import { api } from '../lib/api'
import { MotherDuckChanges, type MotherDuckChange, type Said } from '../components/MotherDuckChanges'
import { MotherDuckLogin, isUnsaved, type LoginDraft } from '../components/MotherDuckLogin'
import { ACCOUNT, Person, Pill, RowName, STATUSES, decide, plainMatch, standsUnder, toKnow, undoDecision, useDrafts, whyNot, type Account, type Decided, type Decision } from '../components/MotherDuckParts'

// #1396, #1922, #2021: MotherDuck Accounts, on the platform's shared list: every login, by where it stands, with the open
// one beside it (MotherDuckLogin), and beside them the changes to explain (MotherDuckChanges). The sync then closes a
// decided login's ticket, on its daily run or at once with Close Their Tickets Now.

/** What the page's address says: the open login (a review ticket's "Link in Featherbase" passes it), or the open change. */
export interface MotherDuckAddress { account?: string; show?: 'changes'; change?: string; full?: true }
const KEY = ['motherduck-linking'] as const
/** As tall as the line the picked rows' actions are in. */
const IN_LINE = '!min-h-7 px-3 !text-sm whitespace-nowrap'
/** From this width on the list's own line has room for the words of Close Their Tickets Now. */
const WORDS_FIT = 900
/** And from this width on also for how many are to be reviewed, which the group's own line says too. */
const COUNT_FITS = 1080

const belongsTo = (a: Account) => a.person?.name ?? a.outside_kind ?? (a.service_account ? 'Service Account' : null)
const maybe = (a: Account) => (belongsTo(a) ? undefined : a.candidates[0])
const count = (rows: unknown[]) => `${rows.length} ${rows.length === 1 ? 'login' : 'logins'}`

export function LinkMotherDuckAccounts({ address, go }: { address: MotherDuckAddress; go: (to: MotherDuckAddress, replace?: boolean) => void }) {
  const qc = useQueryClient(), toast = useToast()
  const list = useQuery({ queryKey: KEY, queryFn: () => api.get<{ accounts: Account[]; changes: MotherDuckChange[]; explained: MotherDuckChange[] }>('/api/motherduck_accounts/linking') })
  const reread = () => qc.invalidateQueries({ queryKey: KEY })
  const { said, say, run, undo } = useChanges(reread)
  const logins = useDrafts<LoginDraft>(), reasons = useDrafts<Said>()
  const [menu, setMenu] = useState<{ at: Anchor; rows: Account[] } | null>(null), [asking, setAsking] = useState<Account[] | null>(null), [busy, setBusy] = useState(false)
  const sync = useMutation({
    mutationFn: () => api.post('/api/motherduck_accounts/sync', {}),
    onSuccess: () => toast({ tone: 'positive', message: 'The sync is queued; see Jobs for its run.' }),
    onError: (error) => toast({ tone: 'negative', message: whyNot(error) }),
  })

  const accounts = list.data?.accounts ?? [], changes = list.data?.changes ?? [], showing = address.show ?? 'accounts'
  const open = (showing === 'accounts' ? address.account : address.change) ?? null, latest = useRef({ accounts, open })
  latest.current = { accounts, open }
  const place: ListPlace = { open, full: Boolean(address.full), layout: null, group: null }
  const onMove = (to: Partial<ListPlace>, replace: boolean) => {
    const next = { ...place, ...to }, row = next.open ?? undefined
    // How the list is laid out is kept for the person, not said in the address.
    if (next.open !== place.open || next.full !== place.full) go({ ...(showing === 'changes' ? { show: 'changes', change: row } : { account: row }), full: (row && next.full) || undefined }, replace)
  }

  /** Takes back what was decided about each, those nobody has changed since; the others are named. */
  const takeBack = (all: { account: Account; answer: Decided }[]) => async () => {
    const not: string[] = []
    for (const { account, answer } of all) await undoDecision(account, answer).catch((error) => not.push(whyNot(error)))
    if (not.length) throw new Error(not.join('. '))
  }
  /** Decides about several, each by the same call as one alone, so that the server's rules hold for every one of them. */
  async function decideEach(rows: Account[], to: (a: Account) => Decision, done: string, not: string) {
    setBusy(true)
    await run(async () => {
      const saved: { account: Account; answer: Decided }[] = [], refused: { account: Account; why: string }[] = []
      for (const account of rows) {
        try { saved.push({ account, answer: await decide(account, to(account)) }) } catch (error) { refused.push({ account, why: whyNot(error) }) }
      }
      const why = refused.map(({ account, why }) => `${account.username} ${not}: ${why}`).join(' ')
      if (!saved.length) throw new Error(why)
      if (why) toast({ tone: 'negative', message: why })
      for (const { account } of saved) logins.keep(account.row_id, undefined)
      return { words: `${count(saved)} ${done}${refused.length ? `. Not ${refused.map(({ account }) => account.username).join(', ')}` : ''}`, undo: takeBack(saved) }
    })
    setBusy(false)
  }
  function dontLink(rows: Account[], kind: OutsideKind) {
    const others = rows.filter((a) => a.outside_kind !== kind)
    if (others.length) void decideEach(others, () => ({ outside_kind: kind }), `marked ${kind}`, `was not marked ${kind}`)
    else toast({ message: `Already marked ${kind}.` })
  }

  function decided(a: Account, words: string, answer: Decided) {
    logins.keep(a.row_id, undefined)
    say({ words, undo: takeBack([{ account: a, answer }]) })
    void reread()
    // Somebody who went on to another login while this was being saved stays there.
    if (standsUnder(a) !== 'To Review' || latest.current.open !== a.row_id) return
    // The next one to review, not the first again. Not a step for Back: that one is decided.
    const queue = latest.current.accounts.filter((each) => each.row_id === a.row_id || standsUnder(each) === 'To Review'), at = queue.findIndex((each) => each.row_id === a.row_id)
    const next = queue[at + 1] ?? queue[at - 1]
    go({ account: next?.row_id, full: (next && address.full) || undefined }, true)
  }

  const header = ({ room }: ListAt): ListHeader => ({
    note: (room.width >= COUNT_FITS || (room.width < WORDS_FIT && room.width > 620)) && <span className="shrink-0 text-sm text-ink-subtle" data-testid="note">{accounts.filter((a) => standsUnder(a) === 'To Review').length} to review</span>,
    more: room.width >= WORDS_FIT ? <Button variant="secondary" disabled={sync.isPending} className="min-h-8 shrink-0 px-3 !text-sm whitespace-nowrap" onClick={() => sync.mutate()}>Close Their Tickets Now</Button>
      : <IconButton label="Close Their Tickets Now" onClick={() => { if (!sync.isPending) sync.mutate() }}><CircleCheck size={16} aria-hidden /></IconButton>,
    under: tabs,
  })
  const tabs = (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3.5 pb-2">
      <Segmented label="Show" value={showing} onChange={(to) => go(to === 'changes' ? { show: 'changes' } : {})} options={[{ value: 'accounts', label: 'Accounts' }, { value: 'changes', label: changes.length ? `Changes · ${changes.length}` : 'Changes' }]} />
      <Link to="/featherbase/admin/table/$table" params={{ table: showing === 'changes' ? 'MotherDuck Account Change' : ACCOUNT }} search={{ filters: undefined }} className={buttonClasses({ variant: 'quiet', className: 'min-h-8 px-3 !text-sm' })}>Open The Table</Link>
    </div>
  )

  return (
    <div data-testid="link-motherduck-accounts" className="flex min-h-0 flex-1 flex-col bg-surface">
      {list.isError && <div className="p-4"><Notice tone="negative">The accounts could not be read.</Notice></div>}
      {list.isPending && <p className="m-0 p-5 text-sm text-ink-muted">Loading…</p>}
      {list.data && (showing === 'changes'
        ? <MotherDuckChanges changes={[...changes, ...list.data.explained]} drafts={reasons} place={place} onMove={onMove} header={{ under: tabs }} settled={said} onRefused={() => void reread()}
          onSaid={(done) => { say(done); void reread() }} openLogin={{ href: (account) => `?account=${encodeURIComponent(account)}`, go: (account) => go({ account }) }} />
        : <RecordList<Account> name="motherduck-accounts" table={ACCOUNT} label="MotherDuck Accounts" rows={accounts} nameOf={(a) => a.username} recordLabel="MotherDuck account"
          place={place} onMove={onMove} start={{ layout: 'table', group: 'status' }} opensFirst={false} whenGone="close" writing={() => Boolean(open && logins.of(open))} settled={said} header={header}
          columns={[
            { name: 'login', label: 'Login', width: '9.5rem', sort: (a) => a.username, cell: (a) => <RowName table={ACCOUNT} row={a.row_id} name={a.username} /> },
            { name: 'belongs', label: 'Belongs To', sort: (a) => belongsTo(a) ?? '', cell: (a) => <Belongs of={a} /> },
            { name: 'know', label: 'To Know', width: '12.5rem', shows: (room) => room.width > 620, sort: (a) => toKnow(a)[0]?.words ?? '', cell: (a) => <Know of={a} draft={logins.of(a.row_id)} /> },
            { name: 'email', label: 'Email', width: '20%', shows: (room) => room.width > 900, sort: (a) => a.email ?? '', cell: (a) => <span className="block truncate text-ink-muted" title={a.email ?? undefined}>{a.email ?? '—'}</span> },
            { name: 'since', label: 'Since', width: '7.5rem', kind: 'date', shows: (room) => room.width > 760, newestFirst: true, sort: (a) => a.first_listed_on, cell: (a) => <span className="text-ink-muted">{a.first_listed_on ? fmtDate(a.first_listed_on) : '—'}</span> },
          ]}
          groupings={[
            groupedBy({ name: 'status', label: 'Status', by: standsUnder, order: STATUSES }),
            groupedBy({ name: 'domain', label: 'Email Domain', none: 'No Email', by: (a) => a.domain.name }),
            groupedBy({ name: 'motherduck', label: 'In MotherDuck', by: (a) => a.account_status, order: ['Active', 'Deprovisioned', 'Removed'] }),
            noGroups(),
          ]}
          search={(a) => [a.username, a.full_name, a.email, belongsTo(a), a.person?.label?.code, ...a.candidates.flatMap((who) => [who.name, who.label?.code])]} searchLabel="Search login, name or email"
          card={(a) => <span className="grid min-w-0 flex-1 gap-1"><RowName table={ACCOUNT} row={a.row_id} name={a.username} /><span className="min-w-0 text-xs text-ink-muted"><Belongs of={a} /></span><span className="min-w-0 empty:hidden [&>*]:max-w-full [&>*]:overflow-hidden"><Know of={a} draft={logins.of(a.row_id)} /></span></span>}
          picked={({ rows }) => <>
            <Button variant="secondary" className={IN_LINE} disabled={busy || !rows.every(plainMatch)} title="For logins to review whose checks all pass" onClick={() => setAsking(rows)}>Link To Their Match</Button>
            <Button variant="secondary" className={IN_LINE} disabled={busy || rows.some((a) => a.service_account)} title="For people’s logins, not a program’s" aria-haspopup="menu" onClick={(e) => setMenu({ at: anchorOf(e.currentTarget), rows })}>Don’t Link</Button>
          </>}
          record={(a, at) => <MotherDuckLogin account={a} at={at} draft={logins.of(a.row_id)} onDraft={(draft) => logins.keep(a.row_id, draft)} onDecided={(words, answer) => decided(a, words, answer)} onRefused={() => void reread()} />}
          empty={{ title: 'No MotherDuck accounts', body: 'The sync brings them in once a day.' }}
          missing={{ title: 'This login is not here', body: 'The link may be wrong. The logins to review are in the list.' }} />)}
      <ChangeSaid said={said} onUndo={() => void undo()} />
      {menu && <ChoiceMenu anchor={menu.at} label="Why they will not be linked" options={OUTSIDE_KINDS.map((label) => ({ label }))} onClose={() => setMenu(null)}
        onPick={(kind) => { dontLink(menu.rows, kind as OutsideKind); setMenu(null) }} />}
      <ConfirmDialog open={Boolean(asking)} tone="primary" title={`Link ${count(asking ?? [])}?`} cancel="Cancel" confirm="Link" busy={busy} busyWords="Linking…" onCancel={() => setAsking(null)}
        body={<span className="block max-h-80 overflow-y-auto">{asking?.map((a) => <AskedAbout key={a.row_id} account={a} />)}</span>}
        onConfirm={async () => {
          // As of the list that was read out: one that somebody changed since is refused.
          await decideEach(asking!, (a) => ({ person: plainMatch(a)!.person }), 'linked', 'was not linked')
          setAsking(null)
        }} />
    </div>
  )
}

const AskedAbout = ({ account: a }: { account: Account }) => {
  const who = plainMatch(a)!
  return <span className="flex items-baseline gap-1.5 py-0.5"><span className="max-w-1/2 shrink-0 wrap-anywhere"><RecordLink table={ACCOUNT} rowId={a.row_id} name={a.username} /></span> to <span className="min-w-0 flex-1"><Person who={{ ...who, id: who.person }} /></span></span>
}

/** The one thing to know of a login in the list; before all else, that something is picked on it and not saved. */
const Know = ({ of: a, draft }: { of: Account; draft?: LoginDraft }) => <Pill of={isUnsaved(a, draft) ? { tone: 'opportunity', words: 'Not saved yet' } : toKnow(a)[0]} />

function Belongs({ of: a }: { of: Account }) {
  const who = a.person ?? (maybe(a) && { ...maybe(a)!, id: maybe(a)!.person })
  if (!who) return belongsTo(a) ? <span className="block truncate">{belongsTo(a)}</span> : <span className="text-ink-subtle">Nobody found</span>
  // The name leads to that person's record, not to this login; a click beside it is one on the row.
  return <span className="flex min-w-0 items-center gap-1.5">{!a.person && <span className="text-ink-subtle">Maybe</span>}
    <span data-elsewhere className="pointer-events-none min-w-0 flex-1 [&_:is(a,[data-testid=person-more-codes])]:pointer-events-auto [&_[data-testid=person-label]]:!block [&_[data-testid=person-label]]:truncate [&_[data-testid=person-label]_*:not([data-part])]:!inline"><Person who={who} /></span></span>
}
