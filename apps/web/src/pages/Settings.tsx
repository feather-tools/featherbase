import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { JOBS_PATH } from 'shared'
import { Card, PageHeader, RecordLink, StatusPill, fmtCount } from '@featherbase/ui-kit'
import { api } from '../lib/api'
import { opensAdminPage, useCapabilities } from '../lib/session'
import { usePageTitle } from '../lib/page-title'
import { GLOSSARY_PATH } from '../lib/glossary'
import { sourceWords } from '../lib/sidebar-rail'
import { WAITING_COUNT_QUERY_KEY } from './WaitingForAccess'
import { INSTANCE_HEALTH_PATH, SETUP_PERSON_LABEL, SETUP_PERSON_PATH, useSetupNeeded } from './InstanceHealth'

// #1623: the Admin's tools on one page, opened from Settings at the sidebar's foot. Each tool shows under the
// condition its sidebar link had; a group with none is left out. The sidebar keeps only places to go.

export const SETTINGS_PATH = '/featherbase/admin/settings'

interface Tool { to: string; label: string; says: string; testid: string; badge?: ReactNode; search?: Record<string, unknown> }
interface SourceRow { row_id: string; engine: string; databases: { name: string }[] | null }
const SOURCE_FIELDS = encodeURIComponent(JSON.stringify(['row_id', 'engine', 'databases']))

/** How many people wait for access, for a System Manager (#429): shown on Settings and on its sidebar entry. */
export function useWaitingCount(canManage: boolean) {
  return useQuery({
    queryKey: WAITING_COUNT_QUERY_KEY,
    queryFn: () => api.get<{ count: number }>('/api/people/waiting_for_access/count'),
    enabled: canManage,
  })
}

export function SettingsPage() {
  usePageTitle('Settings')
  const caps = useCapabilities()
  const canManage = caps?.manage === true
  const waiting = useWaitingCount(canManage).data?.count ?? 0
  const setupNeeded = useSetupNeeded(canManage) !== null
  const sources = useQuery({
    queryKey: ['warehouse-sources'],
    enabled: canManage,
    queryFn: () => api.get<{ data: SourceRow[] }>(`/api/table/Data%20Source?fields=${SOURCE_FIELDS}&order_by=row_id asc&limit=50`),
  })
  const groups: { title: string; testid: string; tools: Tool[]; body?: ReactNode }[] = [
    { title: 'Data', testid: 'settings-group-data', tools: [
      ...(canManage ? [
        { to: '/featherbase/admin/new-table', label: 'New Table', says: 'Make a Table from columns, or from a spreadsheet', testid: 'new-table-link' },
        { to: '/featherbase/admin/import', label: 'Import Data', says: 'Add or change rows from a file', testid: 'import-data-link' },
        { to: '/featherbase/admin/imports', label: 'Past Imports', says: 'What each import changed, and undo it', testid: 'past-imports-link' },
      ] : []),
      // #629: everyone signed in reads the glossary.
      { to: GLOSSARY_PATH, label: 'Glossary', says: 'What the words in this instance mean', testid: 'glossary-link' },
    ] },
    // #772: each data source and the databases it reads; System Managers only.
    ...(canManage ? [{ title: 'Data Sources', testid: 'settings-group-sources', tools: [
      { to: '/featherbase/admin/table/$table/new', label: 'Connect A Source', says: 'Read a database this instance does not hold', testid: 'sidebar-connect-source', search: { prefill: undefined } },
    ], body: <DataSources sources={sources.data?.data ?? []} /> }] : []),
    { title: 'People And Access', testid: 'settings-group-access', tools: [
      // #131: automation credentials are self-service, so the tool shows for everyone in the Admin.
      { to: '/featherbase/admin/access-tokens', label: 'Access Tokens', says: 'Keys for your scripts and agents', testid: 'access-tokens-link' },
      ...(canManage ? [
        // #1772: who has which app, at what level, and why.
        { to: '/featherbase/admin/access', label: 'Apps And Access', says: 'Who can use each app, and what they may do in it', testid: 'apps-and-access-link' },
        { to: '/featherbase/admin/waiting-for-access', label: 'Waiting For Access', says: 'People who signed in and have no role yet', testid: 'waiting-for-access-link',
          badge: waiting > 0 && <StatusPill tone="caution"><span data-testid="waiting-for-access-count">{fmtCount(waiting)} waiting</span></StatusPill> },
        // #1271: who has left, or is not an employee, and can still sign in.
        { to: '/featherbase/admin/leavers-who-can-sign-in', label: 'Leavers Who Can Still Sign In', says: 'People who left and still have a way in', testid: 'leavers-link' },
      ] : []),
      // #1396: MotherDuck accounts still to link to a person. #1772: for whoever holds the job, too.
      ...(opensAdminPage(caps, 'link-motherduck-accounts') ? [
        { to: '/featherbase/admin/link-motherduck-accounts', label: 'Link MotherDuck Accounts', says: 'Warehouse accounts still to match to a person', testid: 'link-motherduck-link' },
      ] : []),
    ] },
    { title: 'This Instance', testid: 'settings-group-instance', tools: [
      ...(canManage ? [
        { to: '/featherbase/admin/setup', label: 'Welcome', says: 'The first steps for a new instance', testid: 'welcome-link' },
        ...(setupNeeded ? [{ to: SETUP_PERSON_PATH, label: SETUP_PERSON_LABEL, says: 'Who looks after this instance', testid: 'setup-administrators-link' }] : []),
        { to: '/featherbase/admin/apps', label: 'Apps', says: 'What is installed, and its version', testid: 'apps-link' },
      ] : []),
      // #1772: a System Manager's, and whoever holds the job Watch Health And Jobs.
      ...(opensAdminPage(caps, 'jobs') ? [{ to: JOBS_PATH, label: 'Jobs', says: 'What runs on a schedule, and how it went', testid: 'jobs-link' }] : []),
      ...(opensAdminPage(caps, 'instance-health') ? [{ to: INSTANCE_HEALTH_PATH, label: 'Instance Health', says: 'Checks that must pass for this instance to work', testid: 'instance-health-link' }] : []),
    ] },
  ].filter((g) => g.tools.length > 0)

  return (
    <div data-testid="settings-page">
      <PageHeader
        className="mb-4"
        title="Settings"
        status={canManage ? 'Everything that sets up this instance, its data and who can use it.' : 'Your own keys, what the words here mean, and the pages your access opens.'}
      />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {groups.map((g) => (
          <Card key={g.title} title={g.title} data-testid={g.testid}>
            <ul className="flex flex-col gap-3 px-4 pb-4 pt-2">
              {g.tools.map((t) => (
                <li key={t.testid} className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-2">
                    {t.to === '/featherbase/admin/table/$table/new'
                      ? <Link to="/featherbase/admin/table/$table/new" params={{ table: 'data-source' }} search={{ prefill: undefined }} className="text-sm font-medium text-action hover:underline" data-testid={t.testid}>{t.label}</Link>
                      : <Link to={t.to} className="text-sm font-medium text-action hover:underline" data-testid={t.testid}>{t.label}</Link>}
                    {t.badge}
                  </span>
                  <span className="text-[13px] text-ink-subtle">{t.says}</span>
                </li>
              ))}
            </ul>
            {g.body}
          </Card>
        ))}
      </div>
    </div>
  )
}

/** Each data source, a link to its record, and under a MotherDuck source the databases it reads (#772). */
function DataSources({ sources }: { sources: SourceRow[] }) {
  if (!sources.length) return null
  return (
    <ul className="flex flex-col gap-2 px-4 pb-4" data-testid="settings-sources">
      {sources.map((s) => (
        <li key={s.row_id} className="flex flex-col gap-1" data-testid="sidebar-source">
          <span className="text-sm" data-testid="sidebar-source-link"><RecordLink table="Data Source" rowId={s.row_id} name={sourceWords(s.row_id)} /></span>
          <span className="text-[13px] text-ink-subtle">A data source{s.engine === 'motherduck' && s.databases?.length ? ` · ${fmtCount(s.databases.length)} database${s.databases.length === 1 ? '' : 's'}` : ''}</span>
          {s.engine === 'motherduck' && (s.databases ?? []).length > 0 && (
            <ul className="flex flex-col gap-1 pl-4">
              {(s.databases ?? []).map((d) => (
                <li key={d.name}>
                  <Link to="/featherbase/admin/source/$name" params={{ name: s.row_id }} search={{ database: d.name, schema: undefined }}
                    className="text-sm text-action hover:underline" data-testid="sidebar-source-database">{sourceWords(d.name)}</Link>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}
