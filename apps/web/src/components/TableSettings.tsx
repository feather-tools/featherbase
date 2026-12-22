import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Card, Notice, PageHeader, RecordLink, buttonClasses, fmtCount, raisedClasses, TABLE_CLASSES, headCellClasses } from '@featherbase/ui-kit/internal'
import { ApiError, api } from '../lib/api'
import { isArchived, isSystemWritten, isView, tableLabel, useMeta, type TableMeta } from '../lib/meta'
import { dataColumns } from '../lib/list-view-columns'
import { useCapabilities, useIsSystemManager } from '../lib/session'
import { usePageTitle } from '../lib/page-title'
import { ModuleCrumb } from './ModuleCrumb'
import { RenameTable } from './RenameTable'
import { ArchiveTable, ArchivedBanner, canArchive } from './ArchiveTable'

// #1623: a Table's design on a page of its own, reached from More → Table Settings on its list. It holds what
// More's Table administration held, under the same conditions; a card with nothing this person may do is left out.
// The server still decides every change.

/** What this person may do to the Table's design, as the list's More offered it. */
export function tableSettingsFor(meta: TableMeta | undefined, caps: { manage?: boolean } | null | undefined, isSystemManager: boolean) {
  const own = Boolean(meta && !meta.system && !isSystemWritten(meta) && !meta.data_source && !isView(meta))
  const columns = Boolean(caps?.manage) && own
  const naming = isSystemManager && !isSystemWritten(meta) && !isView(meta)
  const permissions = isSystemManager && !isView(meta)
  const merge = Boolean(caps?.manage) && own
  const rename = isSystemManager && Boolean(meta && !meta.system && !meta.data_source && meta.kind !== 'settings' && !isSystemWritten(meta))
  const archive = isSystemManager && canArchive(meta) && !isArchived(meta)
  const remove = isSystemManager && Boolean(meta && !meta.system && !isSystemWritten(meta))
  return { columns, naming, permissions, merge, rename, archive, remove, any: Boolean(caps?.manage) || isSystemManager }
}

const GRANTS = [
  { key: 'can_read', label: 'Read' },
  { key: 'can_write', label: 'Change' },
  { key: 'can_create', label: 'Add' },
  { key: 'can_delete', label: 'Delete' },
] as const
type Grant = Record<(typeof GRANTS)[number]['key'], boolean | undefined> & { role: string }

export function TableSettings({ table }: { table: string }) {
  const meta = useMeta(table)
  const label = tableLabel(table, meta.data)
  usePageTitle(`${label} Settings`)
  const caps = useCapabilities()
  const isSystemManager = useIsSystemManager()
  const may = tableSettingsFor(meta.data, caps, isSystemManager)
  const rows = useQuery({
    queryKey: ['table-settings-count', table],
    enabled: Boolean(meta.data),
    queryFn: () => api.post<{ count: number }>('/api/dashboard/count', { table }),
  })

  if (meta.isLoading) return <p className="text-sm text-ink-subtle">Loading…</p>
  if (meta.isError || !meta.data)
    return <p className="text-sm text-negative" data-testid="table-settings-error">{meta.error instanceof ApiError ? meta.error.message : `Cannot load ${table}`}</p>
  const columns = dataColumns(meta.data)
  const noun = isView(meta.data) ? 'view' : 'Table'

  return (
    <div data-testid="table-settings">
      <PageHeader
        className="mb-4"
        breadcrumb={<><Link to="/featherbase/admin/table/$table" params={{ table }} search={{ filters: undefined }} className="hover:text-ink" data-testid="table-settings-list">{label}</Link>{' / Settings'}</>}
        title={`${label} Settings`}
        count={rows.data && <span data-testid="table-settings-rows">{fmtCount(rows.data.count)} row{rows.data.count === 1 ? '' : 's'}</span>}
        status={<>Module <ModuleCrumb meta={meta.data} className="text-action hover:underline" /></>}
      />
      <ArchivedBanner table={table} meta={meta.data} canUnarchive={isSystemManager} />
      {!may.any ? (
        <Notice>You may read {label}, but not change how it is built.</Notice>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {may.columns && (
            <Card title="Columns" actions={<Link to="/featherbase/admin/table/$table/columns" params={{ table }} className={buttonClasses()} data-testid="open-columns">Edit Columns</Link>}>
              <p className="px-4 pb-4 pt-2 text-sm text-ink-muted">{fmtCount(columns.length)} column{columns.length === 1 ? '' : 's'}: {columns.map((c) => c.label ?? c.column_name).join(', ')}</p>
            </Card>
          )}
          {may.naming && (
            <Card title="Naming" actions={<Link to="/featherbase/admin/table/$table/naming" params={{ table }} className={buttonClasses()} data-testid="open-naming">Change Naming</Link>}>
              <p className="px-4 pb-4 pt-2 text-sm text-ink-muted">How new rows of {label} are named.</p>
            </Card>
          )}
          {may.permissions && <WhoCanUseIt table={table} />}
          {may.merge && (
            <Card title="Make Another Table From It">
              <div className="flex flex-col gap-3 px-4 pb-4 pt-2">
                <p className="text-sm text-ink-muted">Merge its rows into another Table.</p>
                <div className="flex flex-wrap gap-2">
                  <Link to="/featherbase/admin/table/$table/merge" params={{ table }} className={buttonClasses()} data-testid="open-merge">Merge Into…</Link>
                </div>
              </div>
            </Card>
          )}
          {(may.rename || may.archive || may.remove) && (
            <Card title="Rename, Archive Or Delete">
              <div className="flex flex-col gap-3 px-4 pb-4 pt-2">
                <p className="text-sm text-ink-muted">
                  {may.archive && `Archive hides ${label} from lists and menus and keeps its rows; you can bring it back. `}
                  {may.remove && `Delete removes ${label} and its rows for good.`}
                </p>
                <div className="flex flex-wrap gap-2">
                  {may.rename && <RenameTable table={table} noun={noun} />}
                  {may.archive && <ArchiveTable table={table} />}
                  {may.remove && <DeleteTable table={table} meta={meta.data} />}
                </div>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}

/** Who may read, change, add and delete rows, as the Table's grants say; Edit Permissions changes them. */
function WhoCanUseIt({ table }: { table: string }) {
  const q = useQuery({
    queryKey: ['permissions', table],
    queryFn: () => api.get<{ perms: Grant[] }>(`/api/permissions/${encodeURIComponent(table)}`),
  })
  const grants = (q.data?.perms ?? []).filter((g) => GRANTS.some((f) => g[f.key]))
  return (
    <Card title="Who Can Use It" className="lg:col-span-2" data-testid="table-settings-grants"
      actions={<Link to="/featherbase/admin/table/$table/permissions" params={{ table }} className={buttonClasses()} data-testid="open-permissions">Edit Permissions</Link>}>
      <div className="px-4 pb-4 pt-2">
        {q.isPending ? <p className="text-sm text-ink-subtle">Loading…</p>
          : grants.length === 0 ? <p className="text-sm text-ink-muted">No role is granted anything here yet.</p>
          : (
            <table className={TABLE_CLASSES}>
              <thead><tr>
                <th className={headCellClasses()}>Role</th>
                {GRANTS.map((f) => <th key={f.key} className={headCellClasses()}>{f.label}</th>)}
              </tr></thead>
              <tbody>
                {grants.map((g) => (
                  <tr key={g.role}>
                    <td className="py-1.5 pr-4 text-sm"><RecordLink table="Role" rowId={g.role} name={g.role} canOpen="ask" /></td>
                    {GRANTS.map((f) => <td key={f.key} className="py-1.5 pr-4 text-sm text-ink-muted">{g[f.key] ? 'Yes' : ''}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </div>
    </Card>
  )
}

/** DEL-J1 (docs/specs/0003-table-deletion.md): deleting the whole Table. The confirmation carries the LIVE row
 *  count, never a bare "sure?". */
function DeleteTable({ table, meta }: { table: string; meta: TableMeta }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const count = useQuery({
    queryKey: ['delete-count', table],
    enabled: confirming,
    queryFn: () => api.post<{ count: number }>('/api/dashboard/count', { table }),
  })
  async function deleteTable() {
    setBusy(true)
    setError(null)
    try {
      await api.delete(`/api/table_def/${encodeURIComponent(table)}`)
      // Drop this table's queries (refetching them would 404), then let the
      // rest of the app refetch what the sweep touched (nav, home pages).
      for (const key of ['meta', 'list', 'doc', 'delete-count', 'table-settings-count', 'permissions'])
        queryClient.removeQueries({ queryKey: [key, table] })
      await navigate({ to: '/featherbase/admin/all-tables' })
      void queryClient.invalidateQueries()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Delete failed')
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" onClick={() => setConfirming(true)} className={buttonClasses({ variant: 'danger' })} data-testid="delete-table">
        {isView(meta) ? 'Delete View…' : 'Delete Table…'}
      </button>
      {/* DEL-J1.2: a real dialog — labelled, Escape-dismissable — that names
          the Table and its live row count before anything irreversible. */}
      {confirming && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40"
          onClick={() => !busy && setConfirming(false)}
          onKeyDown={(e) => e.key === 'Escape' && !busy && setConfirming(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-table-title"
            className={raisedClasses('w-full max-w-md p-4')}
            data-testid="delete-table-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="delete-table-title" className="mb-2 text-base font-semibold text-ink">
              Delete {table}?
            </h2>
            <p className="mb-3 text-sm text-ink-muted" data-testid="delete-table-count">
              {isView(meta)
                ? `The view goes; the rows of ${meta.view_of} stay as they are.`
                : count.data
                ? `${fmtCount(count.data.count)} row${count.data.count === 1 ? '' : 's'} will be permanently deleted.`
                : 'Counting rows…'}{' '}
              This cannot be undone.
            </p>
            {error && (
              <p className="mb-3 text-sm text-negative" data-testid="delete-table-error">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button autoFocus onClick={() => setConfirming(false)} disabled={busy} className={buttonClasses()} data-testid="delete-table-cancel">
                Cancel
              </button>
              <button
                onClick={deleteTable}
                disabled={busy || !count.data}
                className={buttonClasses({ variant: 'danger', className: 'disabled:opacity-40' })}
                data-testid="delete-table-confirm"
              >
                {busy ? 'Deleting…' : isView(meta) ? 'Delete view' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
