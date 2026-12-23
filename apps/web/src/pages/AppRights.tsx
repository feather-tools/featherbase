import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Card, Notice, PageHeader, PersonPicker, RecordLink, Segmented, Select, StatusPill, TextInput, fmtCount, fmtDate } from '@featherbase/ui-kit'
import { api } from '../lib/api'
import { usePageTitle } from '../lib/page-title'

// #1772: rights inside an app, for an administrator. Three screens:
//   Apps And Access        every app, and how many people have it
//   one app                People (who has it, at what level) and What Each Level Allows (the grid of ticks)
//   one person             their apps, and for each one "why can they do this?"
// The usual case is one choice: the app, or the app and a level. The grid and "Also Allow" are one step further in.

type Reach = 'no' | 'own' | 'all'
type Verb = 'view' | 'add' | 'edit' | 'delete'
const VERBS: Verb[] = ['view', 'add', 'edit', 'delete']
const VERB_LABEL: Record<Verb | 'use', string> = { view: 'View', add: 'Add', edit: 'Edit', delete: 'Delete', use: 'Use' }

interface LevelName { key: string; name: string; summary: string | null }
interface AppLine { app: string; title: string; summary: string | null; by_level: boolean; declared: boolean; levels: LevelName[]; people: number }
interface Change { kind: 'record' | 'action'; thing: string; verb: Verb | 'use'; value: Reach; was: Reach }
interface Level { key: string; name: string; summary?: string; records: Record<string, Record<Verb, Reach>>; actions: string[]; changed: Change[] }
interface Extra { kind: 'record' | 'action'; thing: string; verb: string; reach: string; reason: string; ends_on: string | null; in_force: boolean; label?: string }
interface AppAccess {
  app: string; title: string; summary: string | null; declared: boolean
  tables: { name: string; label: string; only_by_actions: string[] }[]
  actions: { name: string; label: string; on: string | null; changes: string[] }[]
  levels: Level[]
  people: { person: string; name: string; email: string | null; level: string; level_name: string | null; reason: string | null; ends_on: string | null; in_force: boolean; given_by: string; given_at: string; extras: Extra[] }[]
}
interface Held { level: string; level_name: string | null; reason: string | null; ends_on: string | null; in_force: boolean; given_by: string; given_at: string; extras?: number }
interface PersonAccess { person: string; name: string; email: string | null; system_manager: boolean; apps: (Omit<AppLine, 'people'> & { held: Held | null })[] }
interface Why {
  person: string; name: string; app: string; title: string; system_manager: boolean; has_app: boolean; held: Held | null
  levels: LevelName[]; extras: Extra[]
  lines: { kind: 'record' | 'action'; thing: string; label: string; verb: Verb | 'use'; value: Reach; because: string[] }[]
}

const reachWords = (value: Reach) => (value === 'no' ? 'No' : value === 'own' ? 'Their own' : 'All')
const errorText = (error: unknown) => (error instanceof Error ? error.message.replace(/^\d+ \w+: /, '') : 'That did not work')

/** One change to who has what: post it, then read everything on these screens again. */
function useChange(path: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post(`/api/app_rights/${path}`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['app-rights'] }),
  })
}

function Crumbs({ children }: { children?: ReactNode }) {
  return (
    <div className="text-xs text-ink-subtle">
      <Link to="/featherbase/admin" className="hover:text-ink">Home</Link>{' / '}
      {children ? <><Link to="/featherbase/admin/access" className="hover:text-ink">Apps And Access</Link>{' / '}{children}</> : 'People and access'}
    </div>
  )
}

const LevelWords = ({ app }: { app: Pick<AppLine, 'declared' | 'levels' | 'by_level'> }) =>
  !app.by_level ? <span className="text-ink-muted">Still given by roles, not moved yet</span>
    : !app.declared ? <span className="text-ink-muted">One level: everything in the app</span>
      : <span className="text-ink-muted">{app.levels.map((l) => l.name).join(' · ')}</span>

// ---- every app ----

export function AccessApps() {
  usePageTitle('Apps And Access')
  const { data, error } = useQuery({ queryKey: ['app-rights', 'apps'], queryFn: () => api.get<{ apps: AppLine[] }>('/api/app_rights/apps') })
  const [person, setPerson] = useState<string | null>(null)
  return (
    <div className="space-y-4" data-testid="access-apps">
      <PageHeader breadcrumb={<Crumbs />} title="Apps And Access" status="Who can use each app, and what they may do in it." />
      {error && <Notice tone="negative">{errorText(error)}</Notice>}
      <Card className="p-4">
        <h2 className="mb-2 text-base font-semibold text-ink">Find A Person</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-80"><PersonPicker value={person} pickOnly onChange={(picked) => setPerson(picked)} /></div>
          {person && <Link className="text-sm font-medium text-action hover:underline" data-testid="access-open-person" to="/featherbase/admin/access/person/$person" params={{ person }} search={{ app: undefined }}>See Their Apps</Link>}
        </div>
      </Card>
      <Card className="p-4">
        <h2 className="mb-2 text-base font-semibold text-ink">Apps</h2>
        <ul>
          {(data?.apps ?? []).map((app) => (
            <li key={app.app} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5 text-sm" data-testid={`access-app-${app.app}`}>
              {app.by_level
                ? <Link to="/featherbase/admin/access/app/$app" params={{ app: app.app }} className="w-48 font-semibold text-action hover:underline">{app.title}</Link>
                : <span className="w-48 font-semibold text-ink">{app.title}</span>}
              <span className="w-28 text-ink">{app.by_level ? `${fmtCount(app.people)} ${app.people === 1 ? 'person' : 'people'}` : ''}</span>
              <LevelWords app={app} />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}

// ---- one app ----

export function AccessApp({ app }: { app: string }) {
  const { data, error } = useQuery({ queryKey: ['app-rights', 'app', app], queryFn: () => api.get<AppAccess>(`/api/app_rights/app/${encodeURIComponent(app)}`) })
  usePageTitle(data ? `Access To ${data.title}` : 'Access')
  const [tab, setTab] = useState<'people' | 'levels'>('people')
  if (error) return <Notice tone="negative">{errorText(error)}</Notice>
  if (!data) return <div data-testid="access-app" />
  return (
    <div className="space-y-4" data-testid="access-app">
      <PageHeader breadcrumb={<Crumbs>{data.title}</Crumbs>} title={`Access To ${data.title}`}
        count={`${fmtCount(data.people.length)} ${data.people.length === 1 ? 'person' : 'people'}`}
        status={data.declared ? 'Give the app at a level. A level is a set of rights the app comes with.' : 'This app has one level. Whoever has it can do everything in it.'} />
      {data.declared && (
        <Segmented label="What to show" value={tab} onChange={setTab}
          options={[{ value: 'people', label: 'People' }, { value: 'levels', label: 'What Each Level Allows' }]} />
      )}
      {tab === 'people' || !data.declared ? <People data={data} /> : <Levels data={data} />}
    </div>
  )
}

function People({ data }: { data: AppAccess }) {
  const give = useChange('give')
  const take = useChange('take')
  const [person, setPerson] = useState<string | null>(null)
  const [level, setLevel] = useState(data.levels[0]?.key ?? '')
  const failed = give.error ?? take.error
  return (
    <>
      <Card className="p-4" data-testid="access-give">
        <h2 className="mb-2 text-base font-semibold text-ink">Give {data.title} To Someone</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-80"><PersonPicker value={person} pickOnly onChange={(picked) => setPerson(picked)} /></div>
          {data.levels.length > 1 && (
            <Select aria-label="Level" data-testid="access-give-level" value={level} onChange={(e) => setLevel(e.target.value)} wrapperClassName="w-44">
              {data.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
            </Select>
          )}
          <Button variant="primary" data-testid="access-give-button" disabled={!person} loading={give.isPending}
            onClick={() => person && give.mutate({ person, app: data.app, level }, { onSuccess: () => setPerson(null) })}>Give</Button>
        </div>
        {data.levels.length > 1 && <p className="mt-2 text-[13px] text-ink-muted">{data.levels.find((l) => l.key === level)?.summary}</p>}
        {failed && <Notice tone="negative" className="mt-3">{errorText(failed)}</Notice>}
      </Card>
      <Card className="p-4" data-testid="access-people">
        <h2 className="mb-2 text-base font-semibold text-ink">Who Has It</h2>
        {data.people.length === 0 && <p className="text-sm text-ink-muted">Nobody yet. System Managers can use every app.</p>}
        <ul>
          {data.people.map((p) => (
            <li key={p.person} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm" data-testid="access-person-line">
              <span className="w-64 min-w-0"><RecordLink table="Person" rowId={p.person} name={p.name} detail={p.email ?? undefined} /></span>
              {data.levels.length > 1 ? (
                <Select aria-label={`Level of ${p.name}`} data-testid="access-level" value={p.level} wrapperClassName="w-40"
                  onChange={(e) => give.mutate({ person: p.person, app: data.app, level: e.target.value, reason: p.reason, ends_on: p.ends_on })}>
                  {!p.level_name && <option value={p.level}>{p.level} (no longer a level)</option>}
                  {data.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
                </Select>
              ) : <span className="w-40 text-ink-muted">Everything</span>}
              {p.extras.length > 0 && <StatusPill tone="caution">+{p.extras.length} also allowed</StatusPill>}
              {p.ends_on && <StatusPill tone={p.in_force ? undefined : 'negative'}>{p.in_force ? 'until' : 'ended'} {fmtDate(p.ends_on)}</StatusPill>}
              <span className="ml-auto flex items-center gap-3">
                <Link className="font-medium text-action hover:underline" data-testid="access-why-link" to="/featherbase/admin/access/person/$person" params={{ person: p.person }} search={{ app: data.app }}>Why?</Link>
                <Button variant="quiet" data-testid="access-take" onClick={() => take.mutate({ person: p.person, app: data.app })}>Remove</Button>
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}

function Levels({ data }: { data: AppAccess }) {
  const change = useChange('change_level')
  const reset = useChange('reset_level')
  const failed = change.error ?? reset.error
  return (
    <>
      <p className="text-sm text-ink-muted">
        The app comes with these levels. A change here is this site's own: it applies to everyone at that level, it is marked, and it stays when the app is upgraded.
      </p>
      {failed && <Notice tone="negative">{errorText(failed)}</Notice>}
      {data.levels.map((level) => {
        const changed = (kind: 'record' | 'action', thing: string, verb: string) => level.changed.find((c) => c.kind === kind && c.thing === thing && c.verb === verb)
        const mark = (c?: Change) => (c ? 'ring-2 ring-caution' : undefined)
        const says = (c?: Change) => (c ? `Changed on this site. The app says: ${reachWords(c.was)}` : undefined)
        return (
          <Card key={level.key} className="p-4" data-testid={`access-level-${level.key}`}>
            <div className="mb-3 flex flex-wrap items-baseline gap-3">
              <h2 className="text-base font-semibold text-ink">{level.name}</h2>
              <span className="text-sm text-ink-muted">{level.summary}</span>
              <span className="ml-auto flex items-center gap-2">
                {level.changed.length
                  ? <><StatusPill tone="caution"><span data-testid="access-level-changed">{level.changed.length} changed on this site</span></StatusPill>
                    <Button variant="quiet" data-testid="access-level-reset" onClick={() => reset.mutate({ app: data.app, level: level.key })}>Put Back</Button></>
                  : <span className="text-[13px] text-ink-muted">As the app says</span>}
              </span>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-ink-muted">
                  <th className="py-1.5 pr-4 font-semibold">Records</th>
                  {VERBS.map((verb) => <th key={verb} className="w-36 py-1.5 pr-3 font-semibold">{VERB_LABEL[verb]}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.tables.map((table) => (
                  <tr key={table.name} data-testid={`access-grid-${level.key}-${table.name}`}>
                    <td className="py-1.5 pr-4 font-medium text-ink">
                      {table.label}
                      {table.only_by_actions.length > 0 && <span className="ml-2 text-xs font-normal text-ink-muted" title="No one sets these by hand, whatever their level">only an action sets: {table.only_by_actions.join(', ')}</span>}
                    </td>
                    {VERBS.map((verb) => {
                      const c = changed('record', table.name, verb)
                      return (
                        <td key={verb} className="py-1.5 pr-3">
                          <Select aria-label={`${level.name}: ${VERB_LABEL[verb]} ${table.label}`} data-testid={`access-cell-${verb}`} title={says(c)} className={mark(c)}
                            value={level.records[table.name]?.[verb] ?? 'no'}
                            onChange={(e) => change.mutate({ app: data.app, level: level.key, kind: 'record', thing: table.name, verb, value: e.target.value })}>
                            <option value="no">No</option>
                            {verb !== 'add' && <option value="own">Their own</option>}
                            <option value="all">{verb === 'add' ? 'Yes' : 'All'}</option>
                          </Select>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {data.actions.length > 0 && (
              <div className="mt-3">
                <div className="mb-1 text-xs font-semibold text-ink-muted">Actions</div>
                <div className="flex flex-wrap gap-x-6 gap-y-1.5">
                  {data.actions.map((action) => {
                    const c = changed('action', action.name, 'use')
                    return (
                      <label key={action.name} className="flex items-center gap-2 text-sm text-ink" title={says(c)}>
                        <input type="checkbox" data-testid={`access-action-${action.name}`} checked={level.actions.includes(action.name)}
                          onChange={(e) => change.mutate({ app: data.app, level: level.key, kind: 'action', thing: action.name, verb: 'use', value: e.target.checked ? 'all' : 'no' })} />
                        {action.label}
                        {c && <StatusPill tone="caution">changed</StatusPill>}
                      </label>
                    )
                  })}
                </div>
                <p className="mt-2 text-[13px] text-ink-muted">An action does its own work on the records it is for, even for someone who can't edit them by hand.</p>
              </div>
            )}
          </Card>
        )
      })}
    </>
  )
}

// ---- one person ----

export function AccessPerson({ person, app: opened }: { person: string; app?: string }) {
  const { data, error } = useQuery({ queryKey: ['app-rights', 'person', person], queryFn: () => api.get<PersonAccess>(`/api/app_rights/person/${encodeURIComponent(person)}`) })
  usePageTitle(data ? `Apps For ${data.name}` : 'Apps For A Person')
  const give = useChange('give')
  const take = useChange('take')
  const [open, setOpen] = useState<string | undefined>(opened)
  if (error) return <Notice tone="negative">{errorText(error)}</Notice>
  if (!data) return <div data-testid="access-person" />
  const failed = give.error ?? take.error
  return (
    <div className="space-y-4" data-testid="access-person">
      <PageHeader breadcrumb={<Crumbs>People</Crumbs>}
        title={<>Apps For <RecordLink table="Person" rowId={data.person} name={data.name} detail={data.email ?? undefined} /></>}
        status="Choose a level to give an app. Open Why? to see everything they can do in it, and where each right comes from." />
      {data.system_manager && <Notice>{data.name} is a System Manager, and can use every app whatever is chosen here.</Notice>}
      {failed && <Notice tone="negative">{errorText(failed)}</Notice>}
      {data.apps.map((app) => (
        <Card key={app.app} className="p-4" data-testid={`access-person-app-${app.app}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="w-48 text-base font-semibold text-ink">{app.title}</span>
            {app.by_level ? (
              <Select aria-label={`${app.title} for ${data.name}`} data-testid="access-person-level" wrapperClassName="w-52" value={app.held?.level ?? ''}
                onChange={(e) => (e.target.value ? give.mutate({ person, app: app.app, level: e.target.value }) : take.mutate({ person, app: app.app }))}>
                <option value="">Doesn't have it</option>
                {app.levels.map((l) => <option key={l.key} value={l.key}>{app.declared ? l.name : 'Has it'}</option>)}
              </Select>
            ) : <LevelWords app={app} />}
            {app.held && <span className="text-ink-muted">given by {app.held.given_by}, {fmtDate(app.held.given_at.slice(0, 10))}</span>}
            {app.held?.ends_on && <StatusPill tone={app.held.in_force ? undefined : 'negative'}>{app.held.in_force ? 'until' : 'ended'} {fmtDate(app.held.ends_on)}</StatusPill>}
            {Boolean(app.held?.extras) && <StatusPill tone="caution">+{app.held!.extras} also allowed</StatusPill>}
            {app.by_level && (app.held || data.system_manager) && (
              <Button variant="quiet" className="ml-auto" data-testid="access-why" onClick={() => setOpen(open === app.app ? undefined : app.app)}>{open === app.app ? 'Hide' : 'Why?'}</Button>
            )}
          </div>
          {open === app.app && app.by_level && <WhyInApp person={person} app={app.app} />}
        </Card>
      ))}
    </div>
  )
}

const SOURCE_TONE = (because: string): 'caution' | undefined => (/^(Also allowed|Not allowed)|changed on this site/.test(because) ? 'caution' : undefined)

function WhyInApp({ person, app }: { person: string; app: string }) {
  const { data, error } = useQuery({ queryKey: ['app-rights', 'why', person, app], queryFn: () => api.get<Why>(`/api/app_rights/why/${encodeURIComponent(person)}/${encodeURIComponent(app)}`) })
  const allow = useChange('allow')
  const disallow = useChange('disallow')
  const [thing, setThing] = useState('')
  const [reason, setReason] = useState('')
  const [until, setUntil] = useState('')
  if (error) return <Notice tone="negative" className="mt-3">{errorText(error)}</Notice>
  if (!data) return null
  const can = data.lines.filter((line) => line.value !== 'no')
  const cannot = data.lines.filter((line) => line.value === 'no')
  const say = (line: Why['lines'][number]) => (line.kind === 'action' ? line.label : `${VERB_LABEL[line.verb]} ${line.label} records`)
  // What could still be allowed: each thing they can't do, and each record right that could be wider.
  const choices = data.lines.flatMap((line) => line.kind === 'action'
    ? (line.value === 'no' ? [{ value: `action|${line.thing}|use|all`, label: `Use the action: ${line.label}` }] : [])
    : (['own', 'all'] as const).filter((reach) => (reach === 'all' ? line.value !== 'all' : line.value === 'no') && !(line.verb === 'add' && reach === 'own'))
        .map((reach) => ({ value: `record|${line.thing}|${line.verb}|${reach}`, label: `${VERB_LABEL[line.verb]} ${line.label} records${line.verb === 'add' ? '' : reach === 'own' ? ' (their own)' : ' (all)'}` })))
  return (
    <div className="mt-4 space-y-4" data-testid="access-why-panel">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs font-semibold text-ink-muted">
            <th className="w-72 py-1.5 pr-4 font-semibold">What {data.name} Can Do</th>
            <th className="w-28 py-1.5 pr-4 font-semibold">Which</th>
            <th className="py-1.5 font-semibold">Why</th>
          </tr>
        </thead>
        <tbody>
          {can.map((line) => (
            <tr key={`${line.kind}/${line.thing}/${line.verb}`} className="align-top" data-testid="access-why-line">
              <td className="py-1.5 pr-4 font-medium text-ink">{say(line)}</td>
              <td className="py-1.5 pr-4 text-ink">{line.kind === 'action' || line.verb === 'add' ? 'Yes' : reachWords(line.value)}</td>
              <td className="py-1.5 text-ink-muted">
                {line.because.map((because, i) => <div key={i}>{SOURCE_TONE(because) ? <StatusPill tone="caution">{because}</StatusPill> : because}</div>)}
              </td>
            </tr>
          ))}
          {can.length === 0 && <tr><td colSpan={3} className="py-2 text-ink-muted">Nothing in this app.</td></tr>}
        </tbody>
      </table>
      {cannot.length > 0 && (
        <p className="text-[13px] text-ink-muted" data-testid="access-why-cannot">
          <span className="font-semibold">Can't:</span> {cannot.map(say).join(' · ')}
          {cannot.filter((line) => line.because.length).map((line) => <span key={`${line.thing}/${line.verb}`} className="ml-2"><StatusPill tone="caution">{say(line)}: {line.because[0]}</StatusPill></span>)}
        </p>
      )}
      {data.has_app && (
        <div data-testid="access-also-allow">
          <div className="mb-1 text-xs font-semibold text-ink-muted">Also Allow {data.name}, And Nobody Else</div>
          {data.extras.map((extra) => (
            <div key={`${extra.kind}/${extra.thing}/${extra.verb}`} className="flex flex-wrap items-center gap-2 py-1 text-sm" data-testid="access-extra">
              <span className="font-medium text-ink">{extra.kind === 'action' ? extra.label : `${VERB_LABEL[extra.verb as Verb]} ${extra.label} records (${extra.reach === 'own' ? 'their own' : 'all'})`}</span>
              <span className="text-ink-muted">because: {extra.reason}</span>
              {extra.ends_on && <StatusPill tone={extra.in_force ? undefined : 'negative'}>{extra.in_force ? 'until' : 'ended'} {fmtDate(extra.ends_on)}</StatusPill>}
              <Button variant="quiet" data-testid="access-extra-remove" onClick={() => disallow.mutate({ person, app, kind: extra.kind, thing: extra.thing, verb: extra.verb })}>Remove</Button>
            </div>
          ))}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Select aria-label="What to also allow" data-testid="access-extra-thing" wrapperClassName="w-72" value={thing} onChange={(e) => setThing(e.target.value)}>
              <option value="">Choose what…</option>
              {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </Select>
            <TextInput aria-label="Why" placeholder="Why (required)" data-testid="access-extra-reason" className="w-72" value={reason} onChange={(e) => setReason(e.target.value)} />
            <TextInput aria-label="Until" type="date" data-testid="access-extra-until" className="w-40" value={until} onChange={(e) => setUntil(e.target.value)} />
            <Button data-testid="access-extra-add" disabled={!thing || !reason.trim()} loading={allow.isPending}
              onClick={() => {
                const [kind, name, verb, reach] = thing.split('|')
                allow.mutate({ person, app, kind, thing: name, verb, reach, reason, ends_on: until || null }, { onSuccess: () => { setThing(''); setReason(''); setUntil('') } })
              }}>Also Allow</Button>
          </div>
          {(allow.error ?? disallow.error) && <Notice tone="negative" className="mt-2">{errorText(allow.error ?? disallow.error)}</Notice>}
        </div>
      )}
    </div>
  )
}
