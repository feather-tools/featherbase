// What Tickets itself keeps of a ticket's life: the reasons given with each move, support's evidence and notes, whom it
// was shared with. (Every changed value, with who and when, is in the platform's history, under Comments.)
import { Fragment, type ReactNode } from 'react'
import type { RecordData } from './api'
import { PersonLink, said } from './person-link'
import { display, stateLabel, time } from './ticket-words.ts'

const WORDS: Record<string, string> = {
  start: 'started it', hold: 'put it on hold', resolve: 'resolved it', reopen: 'reopened it', cancel: 'cancelled it', hand_over: 'handed it over', edit: 'edited it', verify: 'recorded a verification',
  decide: 'decided', fulfill: 'recorded that access was given', evidence: 'recorded evidence', link: 'linked work', note: 'wrote a note', change_raiser: 'changed who raised it', raise_on_behalf: 'raised it for',
  add_rule: 'added a rule', remove_rule: 'removed a rule', transition: 'moved it', shared: 'shared it with', changed: 'changed the share of', stopped: 'took back the share of',
}
const LABELS: Record<string, string> = { reference: 'Where to see it', reason: 'Reason', text: 'Note', url: 'Link', root_cause: 'Root cause', observed_at: 'Seen', handed_to: 'To', handed_from: 'From', old_raiser: 'Was', new_raiser: 'Now', assigned_to: 'Assigned to', original: 'New wording', original_before: 'Earlier wording', active: 'Active employee', parent_ticket: 'Part of' }
/** Kept for the server's checks, or said another way. */
const SILENT = new Set(['before', 'details', 'approval_key', 'verification_key', 'from', 'to', 'rule', 'manual', 'values', 'kind', 'state', 'action', 'raiser'])
const parsed = (value: unknown): RecordData | null => { try { const all = JSON.parse(String(value)); return all && typeof all === 'object' && !Array.isArray(all) ? all : null } catch { return null } }

export interface Told { key: string; by: unknown; at: string; did: ReactNode[]; facts: [string, ReactNode][] }
const say = (key: string, value: unknown) => (key === 'observed_at' ? time(value) : typeof value === 'boolean' ? (value ? 'Yes' : 'No') : key === 'finding' ? stateLabel(String(value)) : said(value))
export function toldOf(event: RecordData, i: number): Told {
  const operation = String(event.operation ?? event.action ?? ''), data = parsed(event.text), facts: [string, ReactNode][] = []
  let did: ReactNode[] = [WORDS[operation] ?? (operation ? stateLabel(operation).toLowerCase() : 'wrote')]
  if (operation === 'transition' && data?.action) did = [`chose ${String(data.action)}`]
  if (operation === 'raise_on_behalf') did.push(' ', said(data?.raiser))
  if (operation === 'decide' && data) did = [`${String(data.decision)} it`]
  if (typeof data?.to === 'string' && !['start', 'hold', 'resolve', 'cancel'].includes(operation)) did.push(`, now ${stateLabel(data.to)}`)
  if (event.person_name) did.push(' ', typeof event.person === 'string' ? <PersonLink id={event.person} given={String(event.person_name)} /> : String(event.person_name), event.ends_on ? `, until ${display(event.ends_on)}` : '')
  if (data) {
    for (const [key, value] of Object.entries(data)) if (!SILENT.has(key) && !(operation === 'decide' && key === 'decision') && value !== null && value !== '') facts.push([LABELS[key] ?? stateLabel(key), say(key, value)])
    if (operation === 'edit') {
      const before = (data.before ?? {}) as RecordData, after = (data.details ?? {}) as RecordData
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) facts.push([stateLabel(key), <>{said(before[key] ?? '(empty)')} → {said(after[key] ?? '(empty)')}</>])
      if (data.state) facts.push(['Status', stateLabel(String(data.state))])
    }
    if (data.values && typeof data.values === 'object') for (const [key, value] of Object.entries(data.values)) facts.push([stateLabel(key), said(value)])
  } else if (event.text) facts.push(['', String(event.text)])
  return { key: String(event.row_id ?? i), by: event.by, at: String(event.at ?? ''), did, facts }
}
export function Timeline({ events }: { events: RecordData[] }) {
  const told = events.map(toldOf).sort((a, b) => a.at.localeCompare(b.at))
  if (!told.length) return <p className="m-0 text-sm text-ink-subtle">Nothing yet.</p>
  return (
    <ul className="m-0 grid list-none gap-2.5 p-0 text-sm" data-testid="timeline">
      {told.map((t) => <li key={t.key} className="grid gap-0.5">
        <span>{said(t.by)} {t.did.map((x, i) => <Fragment key={i}>{x}</Fragment>)} <span className="text-[13px] text-ink-subtle">{time(t.at)}</span></span>
        {t.facts.map(([label, value], i) => <span key={i} className="wrap-anywhere whitespace-pre-wrap text-ink-muted">{label && <span className="text-ink-subtle">{label}: </span>}{typeof value === 'string' && /^https?:\/\//.test(value) ? <a className="text-action" href={value} target="_blank" rel="noreferrer">{value}</a> : value}</span>)}
      </li>)}
    </ul>
  )
}
