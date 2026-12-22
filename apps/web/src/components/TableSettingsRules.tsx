import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { RecordLink, tagClasses } from '@featherbase/ui-kit'
import { api } from '../lib/api'
import { fetchAppCatalog } from '../lib/app-catalog'
import { SettingsList } from './SettingsList'

// #1623 (11a): Table Settings' Rules From Other Packages, the rules other packages add to this Table (ADR 0030 §1,
// #1632), as GET /api/table_def/:name/rules answers them: one per package, in the order they run after the Table's
// own. A package declares one rule entry per Table, so a line is its package; a switched-off package's rule is
// paused. Anyone who may read the Table sees it; a Table no package adds a rule to has no list.

/** One package's rule on the Table, as the server's PackageRule. */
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
  // A package's pages open only where the app switcher lists it for this person (active, with pages of its own, and
  // open to them); anywhere else its name is plain text, never a link to "App is unavailable".
  const catalog = useQuery({ queryKey: ['app-catalog'], queryFn: fetchAppCatalog })
  const opens = new Map((catalog.data ?? []).map((app) => [app.name, app.href]))
  // Left out while it loads and when there are none; a failure shows, never as "no rules".
  if (rules.isPending || (rules.data && !rules.data.rules.length)) return null
  const lines = [...(rules.data?.rules ?? [])].sort((a, b) => a.order - b.order)
  return (
    <SettingsList title="Rules From Other Packages" count={rules.data ? lines.length : undefined}
      note={`Other packages check ${label} too, after its own rules, in this order. A paused one belongs to a package that is off, and does not run.`}
      state={rules.isError ? 'error' : 'ready'} rows={lines} rowKey={(r) => r.app} empty="No other package adds a rule here."
      columns={[
        { key: 'order', header: 'Order', kind: 'count', cell: (r) => r.order },
        { key: 'package', header: 'Package', cell: (r) => <RecordLink table="App" rowId={r.app} name={r.title} href={opens.get(r.app)} canOpen={opens.has(r.app)} /> },
        { key: 'validate', header: 'Checks On Each Save', cell: (r) => r.validate ?? '' },
        { key: 'guard', header: 'Refuses', cell: (r) => r.guard ?? '' },
        { key: 'paused', header: <span className="sr-only">Paused</span>, cell: (r) => r.paused && <span className={tagClasses()}>Paused</span> },
      ]} />
  )
}
