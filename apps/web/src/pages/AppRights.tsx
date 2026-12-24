import { Fragment, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Card, Notice, PageHeader, PersonPicker, RecordLink, Segmented, Select, StatusPill, TextInput, columnAlignClasses, fmtCount, fmtDate } from '@featherbase/ui-kit'
import { DUTY_WORD } from 'shared'
import { api } from '../lib/api'
import { usePageTitle } from '../lib/page-title'

// #1772: one way to give access, for an administrator. Three screens:
//   Apps And Access   every app, the Admin first, and how many people and roles have each
//   one app           Who Has It (people and roles, at a level, with any extra job) and Levels And Jobs
//                     (which jobs each level holds; a job opened shows its pages, its records as a grid, its actions)
//   one person        their apps, and for each one "why can they do this?"
// The usual case is one choice: the app, or the app and a level. A job is one step further in.
// The word "Job" comes from DUTY_WORD, so changing it is one edit.

type Reach = 'no' | 'own' | 'all'
type Verb = 'view' | 'add' | 'edit' | 'delete'
const VERBS: Verb[] = ['view', 'add', 'edit', 'delete']
const VERB_LABEL: Record<Verb | 'use', string> = { view: 'View', add: 'Add', edit: 'Edit', delete: 'Delete', use: 'Use' }
const JOB = DUTY_WORD.one
const JOBS = DUTY_WORD.many

interface LevelName { key: string; name: string; summary: string | null }
interface DutyName { key: string; name: string; summary: string | null; auto: 'view' | 'change' | 'everything' | null }
interface AppLine { app: string; title: string; summary: string | null; by_level: boolean; declared: boolean; levels: LevelName[]; duties: DutyName[]; people: number }
interface Duty extends DutyName {
  pages: { slug: string; title: string }[]; records: Record<string, Record<Verb, Reach>>; columns: Record<string, string[]>; readable?: Record<string, string[]>; actions: string[]; reads: string[]
}
interface Level extends LevelName { duties: string[]; changed: { duty: string; held: boolean }[] }
interface Given { duty: string; name: string | null; reason: string | null; ends_on: string | null; in_force: boolean; given_by: string }
interface Holder {
  holder_kind: 'person' | 'role'; holder: string; name: string; email: string | null; level: string | null; level_name: string | null
  reason: string | null; ends_on: string | null; in_force: boolean; duties: Given[]
}
interface AppAccess {
  app: string; title: string; summary: string | null; declared: boolean
  tables: { name: string; label: string; only_by_actions: string[] }[]
  actions: { name: string; label: string; on: string | null; changes: string[] }[]
  duties: Duty[]; levels: Level[]; holders: Holder[]
  /** What no job names: open to everyone who has the app. */
  open_pages: { slug: string; title: string }[]; open_reads: string[]
}
interface Held { level: string; level_name: string | null; reason: string | null; ends_on: string | null; in_force: boolean; given_by: string; given_at: string }
interface Also { through_role: string | null; kind: 'level' | 'duty'; name: string; ends_on: string | null; in_force: boolean }
interface PersonAccess { person: string; name: string; email: string | null; system_manager: boolean; roles: string[]; apps: (Omit<AppLine, 'people'> & { held: Held | null; also: Also[] })[] }
interface Why {
  person: string; name: string; app: string; title: string; system_manager: boolean; has_app: boolean; has_levels: boolean; held: Held | null
  levels: LevelName[]
  duties: (DutyName & { held: boolean; because: string[]; note: string | null })[]
  own_duties: Given[]
  lines: { kind: 'record' | 'action'; thing: string; label: string; verb: Verb | 'use'; value: Reach; because: string[] }[]
}

const reachWords = (value: Reach) => (value === 'no' ? 'No' : value === 'own' ? 'Their Own' : 'All')
const errorText = (error: unknown) => (error instanceof Error ? error.message.replace(/^\d+ \w+: /, '') : 'That did not work')
const who = (holder: Pick<Holder, 'holder_kind' | 'holder'>) => (holder.holder_kind === 'role' ? { role: holder.holder } : { person: holder.holder })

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

const named = (duties: DutyName[]) => duties.filter((d) => !d.auto)
const LevelWords = ({ app }: { app: Pick<AppLine, 'declared' | 'levels' | 'by_level' | 'duties'> }) =>
  !app.by_level ? <span className="text-ink-muted">Still given by roles, not moved yet</span>
    : !app.declared ? <span className="text-ink-muted">One level: everything in the app</span>
      : app.levels.length ? <span className="text-ink-muted">Levels: {app.levels.map((l) => l.name).join(' · ')}</span>
        : <span className="text-ink-muted">{JOBS}: {named(app.duties).map((d) => d.name).join(' · ')}</span>

/** The roles of this site an app or a job can be given to: never the platform's own, nor one a job is compiled into. */
function useRoles() {
  const { data } = useQuery({ queryKey: ['app-rights', 'roles'], queryFn: () => api.get<{ data: { row_id: string }[] }>(`/api/table/Role?fields=${encodeURIComponent('["row_id"]')}&limit=500&order_by=${encodeURIComponent('row_id asc')}`) })
  return (data?.data ?? []).map((r) => r.row_id).filter((role) => !/^[a-z][a-z0-9_]*:/.test(role) && !['System Manager', 'All', 'Guest', 'Administrator'].includes(role))
}

// ---- every app ----

export function AccessApps() {
  usePageTitle('Apps And Access')
  const { data, error } = useQuery({ queryKey: ['app-rights', 'apps'], queryFn: () => api.get<{ apps: AppLine[] }>('/api/app_rights/apps') })
  const [person, setPerson] = useState<string | null>(null)
  return (
    <div className="space-y-4" data-testid="access-apps">
      <PageHeader breadcrumb={<Crumbs />} title="Apps And Access" status={`Who can use each app, at what level, and with which ${DUTY_WORD.lowerMany}.`} />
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
              <span className="w-40 text-ink">{app.by_level ? `Given to ${fmtCount(app.people)}` : ''}</span>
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
  const levels = data.levels.length > 0
  return (
    <div className="space-y-4" data-testid="access-app">
      <PageHeader breadcrumb={<Crumbs>{data.title}</Crumbs>} title={`Access To ${data.title}`}
        count={`Given to ${fmtCount(data.holders.length)}`}
        status={!data.declared ? 'This app has one level. Whoever has it can do everything in it.'
          : levels ? `Give the app at a level. A level is a ready-made set of ${DUTY_WORD.lowerMany}.`
            : `This app has no levels. Give it one ${DUTY_WORD.lower} at a time.`} />
      {data.declared && (
        <Segmented label="What to show" value={tab} onChange={setTab}
          options={[{ value: 'people', label: 'Who Has It' }, { value: 'levels', label: levels ? `Levels And ${JOBS}` : JOBS }]} />
      )}
      {tab === 'people' || !data.declared ? <Holders data={data} /> : <LevelsAndDuties data={data} />}
    </div>
  )
}

function Holders({ data }: { data: AppAccess }) {
  const give = useChange('give')
  const take = useChange('take')
  const allow = useChange('allow')
  const disallow = useChange('disallow')
  const roles = useRoles()
  const levels = data.levels.length > 0
  const [kind, setKind] = useState<'person' | 'role'>('person')
  const [person, setPerson] = useState<string | null>(null)
  const [role, setRole] = useState('')
  const [level, setLevel] = useState(data.levels[0]?.key ?? '')
  const [duty, setDuty] = useState('')
  const failed = give.error ?? take.error ?? allow.error ?? disallow.error
  const chosen = kind === 'person' ? person : role
  const done = { onSuccess: () => { setPerson(null); setRole(''); setDuty('') } }
  return (
    <>
      <Card className="p-4" data-testid="access-give">
        <h2 className="mb-2 text-base font-semibold text-ink">Give {data.title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <span data-testid="access-give-kind">
            <Segmented label="Give to" value={kind} onChange={setKind} options={[{ value: 'person', label: 'One Person' }, { value: 'role', label: 'Everyone With A Role' }]} />
          </span>
          {kind === 'person'
            ? <div className="w-80"><PersonPicker value={person} pickOnly onChange={(picked) => setPerson(picked)} /></div>
            : (
              <Select aria-label="Role" data-testid="access-give-role" value={role} onChange={(e) => setRole(e.target.value)} className="w-64 shrink-0">
                <option value="">Choose a role…</option>
                {roles.map((name) => <option key={name} value={name}>{name}</option>)}
              </Select>
            )}
          {levels && data.levels.length > 1 && (
            <Select aria-label="Level" data-testid="access-give-level" value={level} onChange={(e) => setLevel(e.target.value)} className="w-44 shrink-0">
              {data.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
            </Select>
          )}
          {!levels && (
            <Select aria-label={JOB} data-testid="access-give-duty" value={duty} onChange={(e) => setDuty(e.target.value)} className="w-72 shrink-0">
              <option value="">Choose a {DUTY_WORD.lower}…</option>
              {data.duties.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
            </Select>
          )}
          <Button variant="primary" data-testid="access-give-button" disabled={!chosen || (!levels && !duty)} loading={give.isPending || allow.isPending}
            onClick={() => chosen && (levels ? give.mutate({ [kind]: chosen, app: data.app, level }, done) : allow.mutate({ [kind]: chosen, app: data.app, duty }, done))}>Give</Button>
        </div>
        <p className="mt-2 text-[13px] text-ink-muted">
          {levels ? data.levels.find((l) => l.key === level)?.summary : data.duties.find((d) => d.key === duty)?.summary}
          {kind === 'role' && ' Everyone who holds the role has it, for as long as they hold the role.'}
        </p>
        {failed && <Notice tone="negative" className="mt-3">{errorText(failed)}</Notice>}
      </Card>
      <Card className="p-4" data-testid="access-people">
        <h2 className="mb-2 text-base font-semibold text-ink">Who Has It</h2>
        {data.holders.length === 0 && <p className="text-sm text-ink-muted">Nobody yet. System Managers can use every app.</p>}
        <ul>
          {data.holders.map((h) => (
            <li key={`${h.holder_kind}/${h.holder}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm" data-testid="access-person-line">
              <span className="w-64 min-w-0">
                {h.holder_kind === 'role'
                  ? <><span className="mr-1 text-ink-muted">Everyone with the role</span><RecordLink table="Role" rowId={h.holder} name={h.name} /></>
                  : <RecordLink table="Person" rowId={h.holder} name={h.name} detail={h.email ?? undefined} />}
              </span>
              {data.levels.length > 1 && h.level ? (
                <Select aria-label={`Level of ${h.name}`} data-testid="access-level" value={h.level} className="w-40 shrink-0"
                  onChange={(e) => give.mutate({ ...who(h), app: data.app, level: e.target.value, reason: h.reason, ends_on: h.ends_on })}>
                  {!h.level_name && <option value={h.level}>{h.level} (no longer a level)</option>}
                  {data.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
                </Select>
              ) : levels && <span className="w-40 text-ink-muted">{h.level ? 'Everything' : `No level, only ${DUTY_WORD.lowerMany}`}</span>}
              {h.ends_on && <StatusPill tone={h.in_force ? undefined : 'negative'}>{h.in_force ? 'until' : 'ended'} {fmtDate(h.ends_on)}</StatusPill>}
              {h.duties.map((d) => (
                <StatusPill key={d.duty} tone={!d.in_force ? 'negative' : levels ? 'caution' : undefined}>
                  <span data-testid="access-holder-duty" title={d.reason ?? undefined}>{levels ? '+ ' : ''}{d.name ?? d.duty}{d.ends_on ? ` ${d.in_force ? 'until' : 'ended'} ${fmtDate(d.ends_on)}` : ''}</span>
                  <button type="button" className="ml-1.5 font-semibold" aria-label={`Take ${d.name ?? d.duty} from ${h.name}`} data-testid="access-holder-duty-remove"
                    onClick={() => disallow.mutate({ ...who(h), app: data.app, duty: d.duty })}>×</button>
                </StatusPill>
              ))}
              <span className="ml-auto flex items-center gap-3">
                {h.holder_kind === 'person' && <Link className="font-medium text-action hover:underline" data-testid="access-why-link" to="/featherbase/admin/access/person/$person" params={{ person: h.holder }} search={{ app: data.app }}>Why?</Link>}
                <Button variant="quiet" data-testid="access-take" onClick={() => take.mutate({ ...who(h), app: data.app })}>Remove</Button>
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}

/** One job, opened: its pages, its records as a grid, and its actions. Read only: the app says what a job holds. */
function DutyOpened({ duty, data }: { duty: Duty; data: AppAccess }) {
  const tables = data.tables.filter((table) => duty.records[table.name])
  const actions = data.actions.filter((action) => duty.actions.includes(action.name))
  return (
    <div className="space-y-3 rounded-control bg-canvas p-3" data-testid={`access-duty-opened-${duty.key}`}>
      {duty.pages.length > 0 && <p className="text-sm text-ink"><span className="font-semibold">Pages:</span> {duty.pages.map((page) => page.title).join(' · ')}</p>}
      {tables.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs font-semibold text-ink-muted">
              <th className={`${columnAlignClasses()} py-1 pr-4 font-semibold`}>Records</th>
              {VERBS.map((verb) => <th key={verb} className={`${columnAlignClasses()} w-28 py-1 pr-3 font-semibold`}>{VERB_LABEL[verb]}</th>)}
            </tr>
          </thead>
          <tbody>
            {tables.map((table) => (
              <tr key={table.name} className="align-top">
                <td className="py-1 pr-4 font-medium text-ink">
                  {table.label}
                  {duty.columns[table.name] && <span className="ml-2 text-xs font-normal text-ink-muted">sets only: {duty.columns[table.name].join(', ')}</span>}
                  {duty.readable?.[table.name] && <span className="ml-2 text-xs font-normal text-ink-muted">reads only: {duty.readable[table.name].join(', ')}</span>}
                  {table.only_by_actions.length > 0 && <span className="ml-2 text-xs font-normal text-ink-muted">only an action sets: {table.only_by_actions.join(', ')}</span>}
                </td>
                {VERBS.map((verb) => {
                  const value = duty.records[table.name][verb]
                  return <td key={verb} className={value === 'no' ? 'py-1 pr-3 text-ink-subtle' : 'py-1 pr-3 text-ink'} data-testid={`access-duty-cell-${verb}`}>{verb === 'add' && value === 'all' ? 'Yes' : reachWords(value)}</td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {actions.length > 0 && <p className="text-sm text-ink"><span className="font-semibold">Actions:</span> {actions.map((action) => action.label).join(' · ')}</p>}
      {duty.reads.length > 0 && <p className="text-sm text-ink" data-testid="access-duty-reads"><span className="font-semibold">Reads:</span> {duty.reads.join(' · ')}</p>}
      {actions.length > 0 && <p className="text-[13px] text-ink-muted">An action does its own work on the records it is for, even for someone who can't edit them by hand.</p>}
    </div>
  )
}

function LevelsAndDuties({ data }: { data: AppAccess }) {
  const change = useChange('change_level')
  const reset = useChange('reset_level')
  const [opened, setOpened] = useState<string | null>(null)
  const failed = change.error ?? reset.error
  const row = (duty: Duty) => (
    <Fragment key={duty.key}>
      <tr className="align-top" data-testid={`access-duty-${duty.key}`}>
        <td className="py-1.5 pr-4">
          <button type="button" className="text-left font-medium text-action hover:underline" data-testid="access-duty-open" aria-expanded={opened === duty.key}
            onClick={() => setOpened(opened === duty.key ? null : duty.key)}>{duty.name}</button>
          {duty.summary && <div className="text-[13px] text-ink-muted">{duty.summary}</div>}
        </td>
        {data.levels.map((level) => {
          const changed = level.changed.find((c) => c.duty === duty.key)
          return (
            <td key={level.key} className="w-32 py-1.5 pr-3">
              <label className="flex items-center gap-2 text-ink" title={changed ? `Changed on this site. The app says: ${changed.held ? 'not in this level' : 'in this level'}` : undefined}>
                <input type="checkbox" data-testid={`access-level-duty-${level.key}`} aria-label={`${level.name} holds ${duty.name}`} checked={level.duties.includes(duty.key)}
                  onChange={(e) => change.mutate({ app: data.app, level: level.key, duty: duty.key, held: e.target.checked })} />
                {changed && <StatusPill tone="caution">changed</StatusPill>}
              </label>
            </td>
          )
        })}
      </tr>
      {opened === duty.key && <tr><td colSpan={1 + data.levels.length} className="pb-3"><DutyOpened duty={duty} data={data} /></td></tr>}
    </Fragment>
  )
  const own = data.duties.filter((d) => !d.auto)
  const auto = data.duties.filter((d) => d.auto)
  return (
    <>
      <p className="text-sm text-ink-muted">
        {data.levels.length > 0
          ? `A ${DUTY_WORD.lower} is one piece of work: its pages, its records and its actions together. A tick puts a ${DUTY_WORD.lower} in a level. A change here is this site's own: it applies to everyone at that level, it is marked, and it stays when the app is upgraded.`
          : `A ${DUTY_WORD.lower} is one piece of work: its pages, its records and its actions together. Open one to see what it holds.`}
      </p>
      {failed && <Notice tone="negative">{errorText(failed)}</Notice>}
      {(data.open_pages.length > 0 || data.open_reads.length > 0) && (
        <div data-testid="access-open-to-all"><Notice>
          Open to everyone who has {data.title}, because no {DUTY_WORD.lower} names them.
          {data.open_pages.length > 0 && <> Pages: {data.open_pages.map((page) => page.title).join(' · ')}.</>}
          {data.open_reads.length > 0 && <> Reads: {data.open_reads.join(' · ')}.</>}
        </Notice></div>
      )}
      <Card className="p-4" data-testid="access-levels">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs font-semibold text-ink-muted">
              <th className={`${columnAlignClasses()} py-1.5 pr-4 font-semibold`}>{JOBS}</th>
              {data.levels.map((level) => (
                <th key={level.key} className={`${columnAlignClasses()} w-32 py-1.5 pr-3 align-bottom font-semibold`} data-testid={`access-level-${level.key}`} title={level.summary ?? undefined}>
                  <div className="text-sm text-ink">{level.name}</div>
                  {level.changed.length > 0 && (
                    <button type="button" className="font-medium text-action hover:underline" data-testid="access-level-reset" onClick={() => reset.mutate({ app: data.app, level: level.key })}>Put Back ({level.changed.length})</button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {own.map(row)}
            {auto.length > 0 && <tr><td colSpan={1 + data.levels.length} className="pb-1 pt-4 text-xs font-semibold text-ink-muted">Every Table's Own {JOBS}</td></tr>}
            {auto.map(row)}
          </tbody>
        </table>
      </Card>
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
        status={`Choose a level to give an app. Open Why? to see every ${DUTY_WORD.lower} they hold in it, and where each one comes from.`} />
      {data.system_manager && <Notice>{data.name} is a System Manager, and can use every app whatever is chosen here.</Notice>}
      {failed && <Notice tone="negative">{errorText(failed)}</Notice>}
      {data.apps.map((app) => (
        <Card key={app.app} className="p-4" data-testid={`access-person-app-${app.app}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="w-48 text-base font-semibold text-ink">{app.title}</span>
            {!app.by_level ? <LevelWords app={app} /> : app.levels.length ? (
              <Select aria-label={`${app.title} for ${data.name}`} data-testid="access-person-level" className="w-52 shrink-0" value={app.held?.level ?? ''}
                onChange={(e) => (e.target.value ? give.mutate({ person, app: app.app, level: e.target.value }) : take.mutate({ person, app: app.app }))}>
                <option value="">Doesn't have it</option>
                {app.levels.map((l) => <option key={l.key} value={l.key}>{app.declared ? l.name : 'Has it'}</option>)}
              </Select>
            ) : <span className="w-52 text-ink-muted">Given {DUTY_WORD.lower} by {DUTY_WORD.lower}</span>}
            {app.held && <span className="text-ink-muted">given by {app.held.given_by}, {fmtDate(app.held.given_at.slice(0, 10))}</span>}
            {app.held?.ends_on && <StatusPill tone={app.held.in_force ? undefined : 'negative'}>{app.held.in_force ? 'until' : 'ended'} {fmtDate(app.held.ends_on)}</StatusPill>}
            {app.also.map((also, i) => (
              <StatusPill key={i} tone={!also.in_force ? 'negative' : also.kind === 'duty' && app.levels.length ? 'caution' : undefined}>
                <span data-testid="access-person-also">{also.kind === 'duty' && app.levels.length ? '+ ' : ''}{also.name}{also.through_role ? ` through the role ${also.through_role}` : ''}{also.ends_on ? ` ${also.in_force ? 'until' : 'ended'} ${fmtDate(also.ends_on)}` : ''}</span>
              </StatusPill>
            ))}
            {app.by_level && (
              <Button variant="quiet" className="ml-auto" data-testid="access-why" onClick={() => setOpen(open === app.app ? undefined : app.app)}>{open === app.app ? 'Hide' : 'Why?'}</Button>
            )}
          </div>
          {open === app.app && app.by_level && <WhyInApp person={person} app={app.app} />}
        </Card>
      ))}
    </div>
  )
}

const SOURCE_TONE = (because: string): 'caution' | undefined => (/^One more|on this site/.test(because) ? 'caution' : undefined)

function WhyInApp({ person, app }: { person: string; app: string }) {
  const { data, error } = useQuery({ queryKey: ['app-rights', 'why', person, app], queryFn: () => api.get<Why>(`/api/app_rights/why/${encodeURIComponent(person)}/${encodeURIComponent(app)}`) })
  const allow = useChange('allow')
  const disallow = useChange('disallow')
  const [duty, setDuty] = useState('')
  const [reason, setReason] = useState('')
  const [until, setUntil] = useState('')
  if (error) return <Notice tone="negative" className="mt-3">{errorText(error)}</Notice>
  if (!data) return null
  const held = data.duties.filter((d) => d.held)
  const taken = data.duties.filter((d) => !d.held && d.note)
  const can = data.lines.filter((line) => line.value !== 'no')
  const cannot = data.lines.filter((line) => line.value === 'no')
  const say = (line: Why['lines'][number]) => (line.kind === 'action' ? line.label : `${VERB_LABEL[line.verb]} ${line.label} records`)
  const mayAdd = data.has_levels ? data.has_app : true
  return (
    <div className="mt-4 space-y-4" data-testid="access-why-panel">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs font-semibold text-ink-muted">
            <th className={`${columnAlignClasses()} w-72 py-1.5 pr-4 font-semibold`}>{JOBS} {data.name} Holds</th>
            <th className={`${columnAlignClasses()} py-1.5 font-semibold`}>Where It Comes From</th>
          </tr>
        </thead>
        <tbody>
          {data.system_manager && <tr><td className="py-1.5 pr-4 font-medium text-ink">Every {DUTY_WORD.lower}</td><td className="py-1.5 text-ink-muted">System Manager: can do everything on this site</td></tr>}
          {held.map((d) => (
            <tr key={d.key} className="align-top" data-testid="access-why-duty">
              <td className="py-1.5 pr-4 font-medium text-ink">{d.name}</td>
              <td className="py-1.5 text-ink-muted">{d.because.map((because, i) => <div key={i}>{SOURCE_TONE(because) ? <StatusPill tone="caution">{because}</StatusPill> : because}</div>)}</td>
            </tr>
          ))}
          {taken.map((d) => (
            <tr key={d.key} className="align-top" data-testid="access-why-taken">
              <td className="py-1.5 pr-4 text-ink-muted">Not {d.name}</td>
              <td className="py-1.5"><StatusPill tone="caution">{d.note}</StatusPill></td>
            </tr>
          ))}
          {held.length === 0 && !data.system_manager && <tr><td colSpan={2} className="py-2 text-ink-muted">None in this app.</td></tr>}
        </tbody>
      </table>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs font-semibold text-ink-muted">
            <th className={`${columnAlignClasses()} w-72 py-1.5 pr-4 font-semibold`}>What {data.name} Can Do</th>
            <th className={`${columnAlignClasses()} w-28 py-1.5 pr-4 font-semibold`}>Which</th>
            <th className={`${columnAlignClasses()} py-1.5 font-semibold`}>From</th>
          </tr>
        </thead>
        <tbody>
          {can.map((line) => (
            <tr key={`${line.kind}/${line.thing}/${line.verb}`} className="align-top" data-testid="access-why-line">
              <td className="py-1.5 pr-4 font-medium text-ink">{say(line)}</td>
              <td className="py-1.5 pr-4 text-ink">{line.kind === 'action' || line.verb === 'add' ? 'Yes' : reachWords(line.value)}</td>
              <td className="py-1.5 text-ink-muted">{line.because.join(' · ')}</td>
            </tr>
          ))}
          {can.length === 0 && <tr><td colSpan={3} className="py-2 text-ink-muted">Nothing in this app.</td></tr>}
        </tbody>
      </table>
      {cannot.length > 0 && <p className="text-[13px] text-ink-muted" data-testid="access-why-cannot"><span className="font-semibold">Can't:</span> {cannot.map(say).join(' · ')}</p>}
      {mayAdd && (
        <div data-testid="access-also-allow">
          <div className="mb-1 text-xs font-semibold text-ink-muted">{data.has_levels ? `One More ${JOB} For ${data.name}, And Nobody Else` : `Give ${data.name} A ${JOB}`}</div>
          {data.own_duties.map((own) => (
            <div key={own.duty} className="flex flex-wrap items-center gap-2 py-1 text-sm" data-testid="access-extra">
              <span className="font-medium text-ink">{own.name}</span>
              {own.reason && <span className="text-ink-muted">because: {own.reason}</span>}
              {own.ends_on && <StatusPill tone={own.in_force ? undefined : 'negative'}>{own.in_force ? 'until' : 'ended'} {fmtDate(own.ends_on)}</StatusPill>}
              <Button variant="quiet" data-testid="access-extra-remove" onClick={() => disallow.mutate({ person, app, duty: own.duty })}>Remove</Button>
            </div>
          ))}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Select aria-label={`Which ${DUTY_WORD.lower}`} data-testid="access-extra-thing" className="w-72 shrink-0" value={duty} onChange={(e) => setDuty(e.target.value)}>
              <option value="">Choose a {DUTY_WORD.lower}…</option>
              {data.duties.filter((d) => !d.held && d.auto !== 'everything').map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
            </Select>
            <TextInput aria-label="Why" placeholder={data.has_levels ? 'Why (required)' : 'Why (optional)'} data-testid="access-extra-reason" className="w-72" value={reason} onChange={(e) => setReason(e.target.value)} />
            <TextInput aria-label="Until" type="date" data-testid="access-extra-until" className="w-40" value={until} onChange={(e) => setUntil(e.target.value)} />
            <Button data-testid="access-extra-add" disabled={!duty || (data.has_levels && !reason.trim())} loading={allow.isPending}
              onClick={() => allow.mutate({ person, app, duty, reason: reason || null, ends_on: until || null }, { onSuccess: () => { setDuty(''); setReason(''); setUntil('') } })}>{data.has_levels ? 'Allow' : 'Give'}</Button>
          </div>
          {(allow.error ?? disallow.error) && <Notice tone="negative" className="mt-2">{errorText(allow.error ?? disallow.error)}</Notice>}
        </div>
      )}
    </div>
  )
}
