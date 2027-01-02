import { Link as RouterLink } from '@tanstack/react-router'
import { MOTHERDUCK_ACCOUNT } from 'shared'
import { PrincipalLink, principalLabel, usePrincipalNameState } from '../lib/people'
import { useCapabilities } from '../lib/session'
import { AgentMark, besideWords, cardClasses, fmtInstant } from '@featherbase/ui-kit'
import { useRowTitle } from '../lib/row-titles'
import { useChangeFormat, type ChangeData } from '../lib/change-format'
import { ActingBy } from './ActAs'

// #825: a Version row is one change to one row of another Table. It reads as
// that change: who changed which row and when, then one line per field with
// its value before and after, in the changed Table's own words. The stored
// JSON stays below, collapsed (FormView's raw details).
export function ChangeRecord({ values }: { values: Record<string, unknown> }) {
  const table = String(values.ref_table ?? '')
  const row = String(values.ref_name ?? '')
  const data = (values.data && typeof values.data === 'object' ? values.data : {}) as ChangeData
  const format = useChangeFormat(table, '—')
  const changed = Array.isArray(data.changed) ? data.changed : []
  // Whom it was shared with is stored by id alone; so is the other record of a merge (#1952).
  const sharedWith = data.sharing?.person ?? data.merge?.other ?? ''
  const { name, loading } = usePrincipalNameState(sharedWith)
  const caps = useCapabilities()
  // So is an account linked to a person. Without its name (still being read, or the account is gone) it is not named.
  const linked = data.motherduck_account
  const accountName = useRowTitle(linked && MOTHERDUCK_ACCOUNT, linked?.account)
  const beside = besideWords({ tag: data.tag, merge: data.merge, ...(linked ? { motherduck_account: { ...linked, account_name: accountName } } : {}), ...(data.sharing ? { sharing: { ...data.sharing, person_name: principalLabel(sharedWith, name, loading) } } : {}) },
    { [sharedWith]: { can_open: Boolean(name && caps && (caps.manage || caps.tables.includes('Person'))), ...(name ? { name } : {}) } })
  const source = data.import_revert ? `Undo of import ${data.import_revert}` : data.import_run ? `Import ${data.import_run}` : null
  return (
    <section data-testid="change-record" className={cardClasses('mb-4 overflow-hidden')}>
      <header data-testid="change-header" className="border-b border-border p-4 text-sm text-ink-muted">
        <h2 className="m-0 mb-1 text-xs font-semibold text-ink-subtle">Changes</h2>
        <div className="text-base font-semibold text-ink">
          {table}
          {row && (
            <>
              {' · '}
              <RouterLink to="/featherbase/admin/table/$table/row/$name" params={{ table, name: row }} search={{ prefill: undefined }} className="text-action hover:underline">
                {row}
              </RouterLink>
            </>
          )}
        </div>
        <div className="mt-1">
          Changed by <span className="font-medium text-ink"><PrincipalLink id={String(values.created_by ?? '')} /></span>
          <ActingBy mark={data.acting} beside={String(values.created_by ?? '')} />
          <AgentMark label={data.agent?.token_label} />
          {data.undo && <span data-testid="change-undo"> · an Undo of what was changed while acting</span>}
          {' · '}
          <span className="whitespace-nowrap">{fmtInstant(values.created_at as string | undefined)}</span>
          {source && <>{' · '}<span className="break-all">{source}</span></>}
        </div>
      </header>
      {data.resolution && (
        <p data-testid="change-resolution" className="m-0 border-b border-border px-4 py-3 text-sm text-ink">
          {format.label(data.resolution.field)}:{' '}
          {data.resolution.decision === 'keep'
            ? `kept the current value instead of ${format.value(data.resolution.field, data.resolution.incoming)}`
            : 'accepted the source; future imports can update this field'}
        </p>
      )}
      {beside ? (
        <p data-testid="change-beside" className="m-0 px-4 py-3 text-sm text-ink"><PrincipalLink id={String(values.created_by ?? '')} /> {beside}</p>
      ) : changed.length === 0 ? (
        <p className="m-0 px-4 py-3 text-sm text-ink-muted">No field changes</p>
      ) : (
        <table className="w-full table-fixed border-collapse text-sm">
          <thead>
            <tr className="text-xs text-ink-subtle">
              <th scope="col" className="w-1/4 px-4 py-2 font-semibold">Field</th>
              <th scope="col" className="px-4 py-2 font-semibold">Before</th>
              <th scope="col" className="px-4 py-2 font-semibold">After</th>
            </tr>
          </thead>
          <tbody>
            {changed.map(([column, before, after], i) => (
              <tr key={i} data-testid="change-row" className="border-t border-border align-top">
                <td className="px-4 py-2 font-medium text-ink [overflow-wrap:anywhere]">{format.label(column)}</td>
                <td className="px-4 py-2 text-ink-muted [overflow-wrap:anywhere]">{format.value(column, before)}</td>
                <td className="px-4 py-2 text-ink [overflow-wrap:anywhere]">{format.value(column, after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
