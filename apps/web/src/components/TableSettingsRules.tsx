import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { RecordLink, tagClasses } from '@featherbase/ui-kit'
import { api } from '../lib/api'
import { CATALOG_ASKED_LATELY, fetchAppCatalog } from '../lib/app-catalog'
import { SettingsList } from './SettingsList'

// #1623 (11a): Table Settings' Rules From Other Apps, the rules other apps add to this Table (ADR 0037 §1,
// #1632), as GET /api/table_def/:name/rules answers them: one per app, in the order they run after the Table's
// own. An app declares one rule entry per Table, so a line is its app; a switched-off app's rule is
// paused. Anyone who may read the Table sees it; a Table no app adds a rule to has no list.

/** One app's rule on the Table, as the server's PackageRule. */
export interface PackageRule {
  app: string
  title: string
  validate?: string
  guard?: string
  order: number
  paused: boolean
}

/** Asked once the Table's description has loaded, so someone who may not read it makes no refused request. */
export function usePackageRules(table: string, enabled: boolean) {
  return useQuery({
    queryKey: ['package-rules', table],
    enabled,
    queryFn: () => api.get<{ table: string; rules: PackageRule[] }>(`/api/table_def/${encodeURIComponent(table)}/rules`),
  })
}

export function RulesList({ label, rules }: { label: string; rules: UseQueryResult<{ rules: PackageRule[] }> }) {
  // An app's pages open only where the app switcher lists it for this person (active, with pages of its own, and
  // open to them); anywhere else its name is plain text, never a link to "App is unavailable".
  const catalog = useQuery({ queryKey: ['app-catalog'], queryFn: fetchAppCatalog, staleTime: CATALOG_ASKED_LATELY })
  const opens = new Map((catalog.data ?? []).map((app) => [app.name, app.href]))
  // Left out while it loads and when there are none; a failure shows, never as "no rules".
  if (rules.isPending || (rules.data && !rules.data.rules.length)) return null
  const lines = [...(rules.data?.rules ?? [])].sort((a, b) => a.order - b.order)
  return (
    <SettingsList title="Rules From Other Apps" count={rules.data ? lines.length : undefined}
      note={`Other apps check ${label} too, after its own rules, in this order. A paused one belongs to an app that is off, and does not run.`}
      state={rules.isError ? 'error' : 'ready'} rows={lines} rowKey={(r) => r.app} empty="No other app adds a rule here."
      columns={[
        { key: 'order', header: 'Order', kind: 'count', cell: (r) => r.order },
        { key: 'app', header: 'App', cell: (r) => <RecordLink table="App" rowId={r.app} name={r.title} href={opens.get(r.app)} canOpen={opens.has(r.app)} /> },
        { key: 'validate', header: 'Checks On Each Save', cell: (r) => r.validate ?? '' },
        { key: 'guard', header: 'Refuses', cell: (r) => r.guard ?? '' },
        { key: 'paused', header: <span className="sr-only">Paused</span>, cell: (r) => r.paused && <span className={tagClasses()}>Paused</span> },
      ]} />
  )
}
