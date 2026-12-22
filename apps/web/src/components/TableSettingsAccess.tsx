import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DrillPane, PaneSection, RecordLink, RoundTick, Select, buttonClasses, labelClasses } from '@featherbase/ui-kit'
import { ApiError, api } from '../lib/api'
import type { TableMeta } from '../lib/meta'
import { SettingsList } from './SettingsList'

// #1623: Table Settings' Who Can Use It list, and the pane a role opens in beside it. It draws today's rights, as the
// Permissions page does: Read, Change, Add and Delete, and on a Table whose rows are submitted, Submit, Cancel and
// Amend. A tick saves that role's rights at once (POST /api/permissions/:table); the server refuses what it must and
// the tick goes back. The list of rights is one array, so a new permission model changes it in one place.

const RIGHTS = [
  { key: 'can_read', label: 'Read' },
  { key: 'can_write', label: 'Change' },
  { key: 'can_create', label: 'Add' },
  { key: 'can_delete', label: 'Delete' },
  { key: 'can_submit', label: 'Submit', submitted: true },
  { key: 'can_cancel', label: 'Cancel', submitted: true },
  { key: 'can_amend', label: 'Amend', submitted: true },
] as const
type Right = (typeof RIGHTS)[number]['key']
export type Grant = { role: string } & Partial<Record<Right, boolean>>

const applies = (def: TableMeta, r: (typeof RIGHTS)[number]) => !('submitted' in r) || Boolean(def.is_submittable)
// A right that does not apply here (Submit on a Table whose rows are not submitted) still shows where a role holds it,
// so it can be taken away: left unseen, it would come alive if the rows were submitted later.
const rightsOf = (def: TableMeta, grants: Grant[] = []) => RIGHTS.filter((r) => applies(def, r) || grants.some((g) => g[r.key]))
const holdsAny = (g: Grant) => RIGHTS.some((r) => g[r.key])
const errorOf = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

export function usePermissions(table: string) {
  return useQuery({
    queryKey: ['permissions', table],
    queryFn: () => api.get<{ roles: string[]; perms: Grant[] }>(`/api/permissions/${encodeURIComponent(table)}`),
  })
}

/** Saves one role's rights, every one of them, as the Permissions page does. */
function useGrantSave(table: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (grant: Grant) =>
      api.post(`/api/permissions/${encodeURIComponent(table)}`, { role: grant.role, ...Object.fromEntries(RIGHTS.map((r) => [r.key, Boolean(grant[r.key])])) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['permissions', table] }),
  })
}

export function AccessList({ def, open, onOpen, onAdd }: {
  def: TableMeta
  open: string | null
  onOpen: (role: string) => void
  onAdd: () => void
}) {
  const perms = usePermissions(def.name)
  const save = useGrantSave(def.name)
  const grants = (perms.data?.perms ?? []).filter((g) => holdsAny(g) || (save.isPending && save.variables?.role === g.role))
  // The role being saved shows its new rights until the server answers.
  const shown = (g: Grant) => (save.isPending && save.variables?.role === g.role ? save.variables : g)
  const canAdd = (perms.data?.roles ?? []).some((role) => !grants.some((g) => g.role === role))
  const rights = rightsOf(def, grants)
  const stale = rights.filter((r) => !applies(def, r))
  return (
    <SettingsList
      title="Who Can Use It"
      count={perms.data ? grants.length : undefined}
      action={canAdd && <button type="button" className={buttonClasses()} onClick={onAdd} data-testid="add-role">Add Role</button>}
      note={stale.length > 0 && <span data-testid="access-stale">{stale.map((r) => r.label).join(', ')} {stale.length === 1 ? 'does' : 'do'} not apply: {def.name}'s rows are not submitted. A role holding {stale.length === 1 ? 'it' : 'them'} would gain {stale.length === 1 ? 'it' : 'them'} if they were; untick to take {stale.length === 1 ? 'it' : 'them'} away.</span>}
      error={save.isError ? errorOf(save.error, 'Could not save the rights') : null}
      state={perms.isPending ? 'loading' : perms.isError ? 'error' : 'ready'}
      rows={grants}
      rowKey={(g) => g.role}
      selected={(g) => g.role === open}
      empty="No role may use it yet."
      columns={[
        { key: 'role', header: 'Role', cell: (g) => (
          <button type="button" className="text-left text-action hover:underline" onClick={() => onOpen(g.role)} data-testid={`role-open-${g.role}`}>{g.role}</button>
        ) },
        ...rights.map((r) => ({ key: r.key, header: r.label, cell: (g: Grant) => (
          <RoundTick label={`${r.label}: ${g.role}`} checked={Boolean(shown(g)[r.key])} saving={save.isPending && save.variables?.role === g.role}
            disabled={save.isPending && save.variables?.role !== g.role} onChange={(v) => save.mutate({ ...g, [r.key]: v })} />
        ) })),
      ]}
    />
  )
}

/** One role's rights on this Table, the same ticks as its line in the list. */
export function RolePane({ def, role, onClose }: { def: TableMeta; role: string; onClose: () => void }) {
  const perms = usePermissions(def.name)
  const save = useGrantSave(def.name)
  const grant = save.isPending && save.variables ? save.variables : perms.data?.perms.find((g) => g.role === role) ?? { role }
  return (
    <DrillPane kind="Role" title={role} onClose={onClose} place="right">
      <p className="text-sm"><RecordLink table="Role" rowId={role} name={`Open the role ${role}`} canOpen="ask" /></p>
      <PaneSection title={`What ${role} May Do With ${def.name}`}>
        <Rights def={def} grant={grant} saving={save.isPending} onChange={(next) => save.mutate(next)} />
        <p className="text-xs text-ink-muted">Each tick saves at once.</p>
        {save.isError && <p className="text-sm text-negative" role="alert" data-testid="role-pane-error">{errorOf(save.error, 'Could not save the rights')}</p>}
      </PaneSection>
    </DrillPane>
  )
}

function Rights({ def, grant, saving, onChange }: { def: TableMeta; grant: Grant; saving?: boolean; onChange: (grant: Grant) => void }) {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-2">
      {rightsOf(def, [grant]).map((r) => (
        <span key={r.key} className="inline-flex items-center gap-2">
          <RoundTick label={r.label} checked={Boolean(grant[r.key])} saving={saving} onChange={(v) => onChange({ ...grant, [r.key]: v })} testid={`role-pane-${r.key}`} />
          <span aria-hidden className="text-sm text-ink">{r.label}</span>
        </span>
      ))}
    </div>
  )
}

/** Add Role: a role that has no rights here yet, and what it may do. The role opens when it is added. */
export function AddRolePane({ def, onClose, onAdded }: { def: TableMeta; onClose: () => void; onAdded: (role: string) => void }) {
  const perms = usePermissions(def.name)
  const save = useGrantSave(def.name)
  const free = (perms.data?.perms ?? []).filter((g) => !holdsAny(g)).map((g) => g.role)
  const [grant, setGrant] = useState<Grant>({ role: '', can_read: true })
  return (
    <DrillPane kind="Role" title="Add Role" onClose={onClose} place="right">
      <form className="flex flex-col gap-3" data-testid="add-role-pane"
        onSubmit={(e) => { e.preventDefault(); if (grant.role && holdsAny(grant)) save.mutate(grant, { onSuccess: () => onAdded(grant.role) }) }}>
        <label className={labelClasses()} htmlFor="add-role-role">Role</label>
        <Select id="add-role-role" value={grant.role} onChange={(e) => setGrant((g) => ({ ...g, role: e.target.value }))} data-testid="add-role-role">
          <option value="">Choose a role…</option>
          {free.map((role) => <option key={role} value={role}>{role}</option>)}
        </Select>
        <Rights def={def} grant={grant} onChange={setGrant} />
        {save.isError && <p className="text-sm text-negative" role="alert">{errorOf(save.error, 'Could not add the role')}</p>}
        <div>
          <button type="submit" className={buttonClasses({ variant: 'primary', className: 'disabled:opacity-40' })}
            disabled={!grant.role || !holdsAny(grant) || save.isPending} data-testid="add-role-go">
            {save.isPending ? 'Adding…' : 'Add Role'}
          </button>
        </div>
      </form>
    </DrillPane>
  )
}
