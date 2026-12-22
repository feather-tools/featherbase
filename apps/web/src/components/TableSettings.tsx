import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { tableHref } from 'shared'
import { Notice, PageHeader, RecordLink, SplitWithPane, buttonClasses, fmtCount, raisedClasses } from '@featherbase/ui-kit'
import { ApiError, api } from '../lib/api'
import { isArchived, isSystemWritten, isView, tableLabel, useMeta, type TableMeta } from '../lib/meta'
import { useCapabilities, useIsSystemManager, usePickableTables } from '../lib/session'
import { usePageTitle } from '../lib/page-title'
import { ModuleCrumb } from './ModuleCrumb'
import { RenameTable } from './RenameTable'
import { ArchiveTable, ArchivedBanner, canArchive } from './ArchiveTable'
import { SaveAsView } from './TableViews'
import { namingPreview } from './NamingControl'
import { SettingsList } from './SettingsList'
import { AddColumnPane, ColumnPane, ColumnsList, columnsModeOf } from './TableSettingsColumns'
import { AccessList, AddRolePane, RolePane } from './TableSettingsAccess'
import { RulesList, usePackageRules } from './TableSettingsRules'

// #1623: a Table's design on a page of its own, reached from More → Table Settings on its list: one page of lists
// (Columns, Who Can Use It, Rules From Other Packages, This Table), each opening its pane beside them.
// It holds what More's Table administration held, under the same conditions; a list or line with nothing this
// person may do is left out. The server still decides every change.

/** What this person may do to the Table's design, as the list's More offered it. */
export function tableSettingsFor(meta: TableMeta | undefined, caps: { manage?: boolean } | null | undefined, isSystemManager: boolean) {
  const own = Boolean(meta && !meta.system && !isSystemWritten(meta) && !meta.data_source && !isView(meta))
  // #1623: platform and outside Tables have a Columns list too, as far as each allows.
  const columnsMode = caps?.manage ? columnsModeOf(meta) : null
  const naming = isSystemManager && !isSystemWritten(meta) && !isView(meta)
  const permissions = isSystemManager && !isView(meta)
  const merge = Boolean(caps?.manage) && own
  const rename = isSystemManager && Boolean(meta && !meta.system && !meta.data_source && meta.kind !== 'settings' && !isSystemWritten(meta))
  const archive = isSystemManager && canArchive(meta) && !isArchived(meta)
  const remove = isSystemManager && Boolean(meta && !meta.system && !isSystemWritten(meta))
  // New View… as More offers it on the list.
  const views = isSystemManager && meta?.kind === 'table' && !meta.data_source && !isSystemWritten(meta) && !isArchived(meta)
  return { columns: columnsMode, naming, permissions, merge, rename, archive, remove, views, any: Boolean(caps?.manage) || isSystemManager }
}

const ACTION = 'whitespace-nowrap text-action hover:underline'

type Open = { kind: 'column'; name: string } | { kind: 'add-column' } | { kind: 'role'; role: string } | { kind: 'add-role' } | null

export function TableSettings({ table }: { table: string }) {
  const meta = useMeta(table)
  const label = tableLabel(table, meta.data)
  usePageTitle(`${label} Settings`)
  const caps = useCapabilities()
  const isSystemManager = useIsSystemManager()
  const may = tableSettingsFor(meta.data, caps, isSystemManager)
  const [open, setOpen] = useState<Open>(null)
  const rows = useQuery({
    queryKey: ['table-settings-count', table],
    enabled: Boolean(meta.data),
    queryFn: () => api.post<{ count: number }>('/api/dashboard/count', { table }),
  })
  const rules = usePackageRules(table, Boolean(meta.data))

  if (meta.isLoading) return <p className="text-sm text-ink-subtle">Loading…</p>
  if (meta.isError || !meta.data)
    return <p className="text-sm text-negative" data-testid="table-settings-error">{meta.error instanceof ApiError ? meta.error.message : `Cannot load ${table}`}</p>
  const def = meta.data
  const close = () => setOpen(null)
  const column = open?.kind === 'column' ? def.columns.find((c) => c.column_name === open.name) : undefined
  // A pane opens beside the lists, which narrow to make room; a column renamed or removed closes its pane.
  const pane = open?.kind === 'column' ? (column && may.columns && may.columns !== 'platform' ? <ColumnPane key={column.column_name} def={def} mode={may.columns} column={column} onClose={close} /> : null)
    : open?.kind === 'add-column' ? <AddColumnPane def={def} onClose={close} onAdded={(name) => setOpen({ kind: 'column', name })} />
    : open?.kind === 'role' ? <RolePane key={open.role} def={def} role={open.role} onClose={close} />
    : open?.kind === 'add-role' ? <AddRolePane def={def} onClose={close} onAdded={(role) => setOpen({ kind: 'role', role })} />
    : null

  return (
    <div data-testid="table-settings" data-rules={rules.isPending ? 'loading' : 'loaded'}>
      <PageHeader
        className="mb-4"
        breadcrumb={<><Link to="/featherbase/admin/table/$table" params={{ table }} search={{ filters: undefined }} className="hover:text-ink" data-testid="table-settings-list">{label}</Link>{' / Settings'}</>}
        title={`${label} Settings`}
        count={rows.data && <span data-testid="table-settings-rows">{fmtCount(rows.data.count)} row{rows.data.count === 1 ? '' : 's'}</span>}
        status={<>Module <ModuleCrumb meta={def} className="text-action hover:underline" /></>}
      />
      <ArchivedBanner table={table} meta={def} canUnarchive={isSystemManager} />
      {!may.any ? (
        <div className="grid gap-8 pb-8">
          <Notice>You may read {label}, but not change how it is built.</Notice>
          <RulesList label={label} rules={rules} />
        </div>
      ) : (
        <SplitWithPane place="right" pane={pane}>
          <div className="grid gap-8 pb-8">
            {may.columns && <ColumnsList def={def} mode={may.columns} open={open?.kind === 'column' ? open.name : null}
              onOpen={(name) => setOpen({ kind: 'column', name })} onAdd={() => setOpen({ kind: 'add-column' })} />}
            {may.permissions && <AccessList def={def} open={open?.kind === 'role' ? open.role : null}
              onOpen={(role) => setOpen({ kind: 'role', role })} onAdd={() => setOpen({ kind: 'add-role' })} />}
            <RulesList label={label} rules={rules} />
            <ThisTable def={def} label={label} may={may} rows={rows.data?.count} />
          </div>
        </SplitWithPane>
      )}
    </div>
  )
}

type Line = { what: string; now: ReactNode; action: ReactNode }

/** The Table's own settings, one line each with its action on the right; a line this person may not act on is left out. */
function ThisTable({ def, label, may, rows }: { def: TableMeta; label: string; may: ReturnType<typeof tableSettingsFor>; rows?: number }) {
  const table = def.name
  const views = (usePickableTables() ?? []).filter((t) => t.kind === 'view' && t.view_of === table)
  const labelOf = (column: string) => def.columns.find((c) => c.column_name === column)?.label || column
  const lines = ([
    may.rename && { what: 'Name', now: <RecordLink table="Table" rowId={table} name={table} href={tableHref(table)} />, action: <RenameTable table={table} noun={isView(def) ? 'view' : 'Table'} className={ACTION} /> },
    may.naming && { what: 'Row IDs', now: namingPreview(def.id_pattern, labelOf), action: <Link to="/featherbase/admin/table/$table/naming" params={{ table }} className={ACTION} data-testid="open-naming">Change…</Link> },
    may.views && { what: 'Views', action: <SaveAsView table={table} filters={[]} className={ACTION} />,
      now: views.length ? <span className="flex flex-wrap gap-x-3">{views.map((v) => <RecordLink key={v.row_id} table="Table" rowId={v.row_id} name={v.row_id} href={tableHref(v.row_id)} />)}</span>
        : 'None yet. A view is a filtered copy of this list with its own name.' },
    may.merge && { what: 'Merge', now: 'Move its rows into another Table.', action: <Link to="/featherbase/admin/table/$table/merge" params={{ table }} className={ACTION} data-testid="open-merge">Merge Into…</Link> },
    may.archive && { what: 'Archive', now: `Hides ${label} from lists and menus and keeps its rows; you can bring it back.`, action: <ArchiveTable table={table} className={ACTION} /> },
    may.remove && { what: 'Delete', now: isView(def) ? `Removes the view; the rows of ${def.view_of} stay.` : `Removes ${label} and ${rows == null ? 'its rows' : `its ${fmtCount(rows)} row${rows === 1 ? '' : 's'}`} for good.`,
      action: <DeleteTable table={table} meta={def} /> },
  ] as (Line | false)[]).filter((l): l is Line => Boolean(l))
  if (!lines.length) return null
  return (
    <SettingsList title="This Table" rows={lines} rowKey={(l) => l.what} empty="Nothing to change here."
      columns={[
        { key: 'what', header: 'Setting', cell: (l) => l.what },
        { key: 'now', header: 'Now', cell: (l) => l.now },
        { key: 'action', header: <span className="sr-only">Action</span>, cell: (l) => <div className="flex justify-end">{l.action}</div> },
      ]} />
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
      // The shell's list of Tables loses it now, so All tables never shows it while that list is read again.
      queryClient.setQueryData<{ data: { row_id: string }[] }>(['tables'], (old) => old && { ...old, data: old.data.filter((t) => t.row_id !== table) })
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
