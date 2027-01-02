// #1196: a ticket's data quality rules. Each is one gap a filter describes,
// counted live as the viewer; a person sees them as a list, a table or tiles.
import { useEffect, useState, type ReactNode } from 'react'
import { PersonById, Segmented, Select, StatusPill, TABLE_CLASSES, TextArea, TextInput, cellClasses, headCellClasses, pageCalls, useSavedChoice, Button } from '@featherbase/ui-kit'
import { Part } from './layouts/TicketView'
import { Small } from './layouts/parts'
import { read, type RecordData } from './api'
import { person } from './ticket-words'
import { boxSize } from './ticket-fields'
import { PersonField } from './custom/PickMenu'

const Label = ({ title, children }: { title: string; children: React.ReactNode }) => <label className="grid gap-1.5 text-[13px] text-ink-subtle">{title}{children}</label>

export type Filter = [string, string, unknown]
export type Rule = {
  row_id: string
  title: string
  table: string
  filters: Filter[]
  severity: string
  owner?: string | null
  how_to_fix?: string | null
  rows_when_raised: number
  rows_left: number | null
}
type Mutate = (name: string, payload: RecordData) => Promise<boolean>
const SEVERITY_TONE = { High: 'negative', Medium: 'caution', Low: 'neutral' } as Record<string, 'negative' | 'caution' | 'neutral'>
const OPERATORS: [string, string][] = [['=', 'is'], ['!=', 'is not'], ['is blank', 'is blank'], ['is not blank', 'is not blank']]
const valueless = (op: string) => op.includes('blank')

const count = (n: number) => n.toLocaleString('en-IN')
const rows = (n: number) => `${count(n)} ${n === 1 ? 'row' : 'rows'}`
/** The platform list of the rule's Table, filtered to exactly its rows (the Admin list's address). */
export function rowsHref(rule: Pick<Rule, 'table' | 'filters'>) {
  const slug = rule.table.toLowerCase().replace(/[-_\s]+/g, ' ').trim().replace(/ /g, '-')
  return `/featherbase/admin/table/${encodeURIComponent(slug)}?filters=${encodeURIComponent(JSON.stringify(rule.filters))}`
}
export function describeFilters(filters: Filter[]) {
  return filters.map(([column, op, value]) => `${column} ${OPERATORS.find(([key]) => key === op)?.[1] ?? op}${valueless(op) ? '' : ` "${String(value)}"`}`).join(' and ')
}
function Severity({ value }: { value: string }) {
  return <StatusPill tone={SEVERITY_TONE[value] ?? 'neutral'}>{value}</StatusPill>
}
function Left({ rule }: { rule: Rule }) {
  if (rule.rows_left === null) return <span className="text-[13px] text-ink-subtle" title="You can't read this Table's rows, so they aren't counted for you">No access (raised with {count(rule.rows_when_raised)})</span>
  if (rule.rows_left === 0) return <span className="text-[13px] text-positive">All clear (was {count(rule.rows_when_raised)})</span>
  if (rule.rows_left > rule.rows_when_raised) return <span className="text-[13px] text-ink-muted"><b>{count(rule.rows_left)}</b> left (was {count(rule.rows_when_raised)})</span>
  return <span className="text-[13px] text-ink-muted"><b>{count(rule.rows_left)}</b> of {count(rule.rows_when_raised)} left</span>
}
function Open({ rule }: { rule: Rule }) {
  return rule.rows_left ? <a className="text-[13px] text-action" href={rowsHref(rule)} target="_blank" rel="noreferrer">Open these rows →</a> : null
}
function Remove({ rule, mutate }: { rule: Rule; mutate: Mutate }) {
  const [reason, setReason] = useState<string | null>(null)
  if (reason === null) return <Small variant="quiet" className="!min-h-7 px-2" onClick={() => setReason('')} aria-label={`Remove ${rule.title}`}>Remove</Small>
  return <form className="flex w-full gap-2" aria-label={`Remove ${rule.title}`} onSubmit={(e) => { e.preventDefault(); void mutate('remove_rule', { rule: rule.row_id, reason }) }}>
    <TextInput required autoFocus value={reason} placeholder="Why remove it?" aria-label="Why remove it?" onChange={(e) => setReason(e.target.value)} className={boxSize} /><Small type="submit" variant="danger">Remove</Small><Small variant="quiet" onClick={() => setReason(null)}>Cancel</Small></form>
}

const Owner = ({ rule }: { rule: Rule }) => (rule.owner ? <span className="text-[13px] text-ink-subtle" data-testid="rule-owner">Owner: <PersonById id={rule.owner} given={person(rule.owner)} layout="inline" className="[container-type:normal]" /></span> : null)
const About = ({ rule, table = true }: { rule: Rule; table?: boolean }) => <>
  <span className="text-[13px] text-ink-subtle">{table ? `${rule.table}, where` : 'Where'} {describeFilters(rule.filters)}</span>
  {rule.how_to_fix && <span className="text-[13px] text-ink-muted">{rule.how_to_fix}</span>}</>

type Laid = { rules: Rule[]; /** What removes one, for those who may. */ remove?: (rule: Rule) => ReactNode }
const AsList = ({ rules, remove }: Laid) => <div>{rules.map((rule) => <div key={rule.row_id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 py-1.5 text-sm">
  <span><Severity value={rule.severity} /></span><span className="grid"><b className="font-medium text-ink">{rule.title}</b><About rule={rule} /><Owner rule={rule} />
    <span className="flex min-h-7 flex-wrap items-center gap-x-3"><Left rule={rule} /><Open rule={rule} />{remove?.(rule)}</span></span></div>)}</div>
const AsTable = ({ rules, remove }: Laid) => <table className={TABLE_CLASSES}>
  <thead><tr>{['Severity', 'Rule', 'Rows'].map((name, i) => <th key={name} className={headCellClasses({ first: i === 0, last: i === 2 })}>{name}</th>)}</tr></thead>
  <tbody>{rules.map((rule) => <tr key={rule.row_id} className="group">
    <td className={cellClasses({ first: true })}><Severity value={rule.severity} /></td>
    <td className={cellClasses({ className: 'w-full' })}><span className="grid"><b className="font-medium text-ink">{rule.title}</b><About rule={rule} /><Owner rule={rule} /></span></td>
    <td className={cellClasses({ last: true })}><span className="grid justify-items-start gap-1 whitespace-nowrap"><Left rule={rule} /><Open rule={rule} />{remove?.(rule)}</span></td></tr>)}</tbody></table>
const AsTiles = ({ rules, remove }: Laid) => <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2.5">{rules.map((rule) => {
  const done = rule.rows_left === null ? null : Math.max(0, Math.min(100, Math.round(((rule.rows_when_raised - rule.rows_left) / rule.rows_when_raised) * 100)))
  return <article key={rule.row_id} aria-label={rule.title} className="flex flex-col gap-1.5 rounded-lg border border-border p-3 text-sm">
    <span className="flex items-center gap-2"><Severity value={rule.severity} /><span className="min-w-0 truncate text-[13px] text-ink-subtle">{rule.table}</span></span>
    <b className="font-medium text-ink">{rule.title}</b><About rule={rule} table={false} /><Left rule={rule} />
    {done !== null && <span role="progressbar" aria-label={`${rule.title} fixed`} aria-valuenow={done} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-fill"><span className="block h-full rounded-full bg-action" style={{ width: `${done}%` }} /></span>}
    <Owner rule={rule} /><span className="mt-auto flex flex-wrap items-center gap-2"><Open rule={rule} />{remove?.(rule)}</span></article>
})}</div>
const LAYOUTS = { List: AsList, Table: AsTable, Tiles: AsTiles }
type Layout = keyof typeof LAYOUTS
const NAMES = Object.keys(LAYOUTS) as Layout[]

/** The rules on a ticket; `tables` is given to those who may add and remove them. */
export function RulesCard({ rules, tables, owners, me, mutate, busy }: { rules: Rule[]; tables?: string[]; owners: { row_id: string; full_name: string }[]; me: string; mutate: Mutate; busy: boolean }) {
  const [adding, setAdding] = useState(false), editable = Array.isArray(tables)
  const [layout, setLayout] = useSavedChoice<Layout>('rules.layout', 'List', { valid: NAMES }), Shown = LAYOUTS[layout]
  if (!rules.length && !editable) return null
  const left = rules.reduce((sum, rule) => sum + (rule.rows_left ?? 0), 0)
  // All clear only when every rule was counted: an uncounted one may still have rows.
  const summary = !rules.length ? 'none yet' : left ? `${rows(left)} still to fix` : rules.every((rule) => rule.rows_left === 0) ? 'all clear' : String(rules.length)
  return (
    <Part title="Rules" note={summary} testid="rules" side={rules.length > 0 && <Segmented label="Rules layout" value={layout} onChange={setLayout} options={NAMES.map((name) => ({ value: name, label: name }))} />}>
      {!rules.length && <p className="m-0 text-[13px] text-ink-subtle">A rule counts the rows one filter describes, such as every buyer whose person is blank.</p>}
      {rules.length > 0 && <Shown rules={rules} remove={editable ? (rule) => <Remove rule={rule} mutate={mutate} /> : undefined} />}
      {editable && (adding ? <AddRule tables={tables} owners={owners} me={me} mutate={mutate} busy={busy} close={() => setAdding(false)} /> : <Small className="justify-self-start" onClick={() => setAdding(true)}>Add A Rule</Small>)}
    </Part>
  )
}

type Column = { column_name: string; label?: string; column_type?: string; hidden?: boolean | number }
async function columnsOf(table: string): Promise<Column[] | null> {
  const meta = await pageCalls.get<{ columns: Column[] }>(`/api/table/${encodeURIComponent(table)}:meta`).catch(() => null)
  if (!meta) return null
  return meta.columns.filter((c) => !c.hidden && c.column_type !== 'Sub-table')
}
type Preview = { state: 'idle' } | { state: 'counting' } | { state: 'counted'; count: number | null }

export function AddRule({ tables, owners, me, mutate, busy, close }: {
  tables: string[]
  owners: { row_id: string; full_name: string }[]
  me: string
  mutate: Mutate
  busy: boolean
  close: () => void
}) {
  const [table, setTable] = useState(''), [owner, setOwner] = useState<string | null>(null)
  // null: this person may not read the Table's columns.
  const [columns, setColumns] = useState<Column[] | null>([])
  const [conditions, setConditions] = useState<Filter[]>([['', '=', '']])
  const [preview, setPreview] = useState<Preview>({ state: 'idle' })
  useEffect(() => {
    setColumns([])
    setConditions([['', '=', '']])
    if (table) void columnsOf(table).then(setColumns)
  }, [table])
  const complete = conditions.filter(([column, op, value]) => column && (valueless(op) || String(value ?? '') !== ''))
  const ready = Boolean(table) && complete.length === conditions.length
  const key = JSON.stringify([table, complete])
  useEffect(() => {
    if (!ready) return setPreview({ state: 'idle' })
    setPreview({ state: 'counting' })
    let current = true
    const timer = setTimeout(() => {
      void read<{ count: number | null }>('rule_preview', { table, filters: complete })
        .then((answer) => { if (current) setPreview({ state: 'counted', count: answer.count }) }, () => { if (current) setPreview({ state: 'idle' }) })
    }, 250)
    return () => { current = false; clearTimeout(timer) }
  }, [key])
  const change = (i: number, at: 0 | 1 | 2, value: string) =>
    setConditions((list) => list.map((c, k) => (k === i ? (Object.assign([...c], { [at]: value }) as Filter) : c)))
  const matches = preview.state === 'counted' ? preview.count : undefined
  return (
    <form id="action-add-rule" className="rounded-lg bg-subtle p-4" onSubmit={async (e) => {
      e.preventDefault()
      const data = Object.fromEntries(new FormData(e.currentTarget))
      if (await mutate('add_rule', { title: data.title, table, filters: complete.map(([c, op, v]) => [c, op, valueless(op) ? null : v]),
        severity: data.severity, owner, how_to_fix: data.how_to_fix || null })) close()
    }}>
      <fieldset disabled={busy} className="m-0 grid gap-3 border-0 p-0">
        <h4 className="m-0 text-sm font-semibold text-ink">Add A Rule</h4>
        <Label title="Table">
          <Select className={boxSize} required value={table} onChange={(e) => setTable(e.target.value)}>
            <option value="">Choose a linked Table</option>
            {tables.map((name) => <option key={name} value={name}>{name}</option>)}
          </Select>
        </Label>
        {table && columns === null && <p className="m-0 text-[13px] text-ink-muted">You may not read {table}, so its columns can't be offered and no rule can be counted on it.</p>}
        {table && columns !== null && (
          <div className="grid gap-2" role="group" aria-label="Conditions">
            {conditions.map(([column, op, value], i) => (
              <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2" key={i}>
                <Select className={boxSize} aria-label={`Column ${i + 1}`} value={column} onChange={(e) => change(i, 0, e.target.value)}>
                  <option value="">Column</option>
                  {columns.map((c) => <option key={c.column_name} value={c.column_name}>{c.label || c.column_name}</option>)}
                </Select>
                <Select className={boxSize} aria-label={`Operator ${i + 1}`} value={op} onChange={(e) => change(i, 1, e.target.value)}>
                  {OPERATORS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </Select>
                {valueless(op) ? <span /> : <TextInput className={boxSize} aria-label={`Value ${i + 1}`} value={String(value ?? '')} onChange={(e) => change(i, 2, e.target.value)} />}
                {conditions.length > 1 && <Small variant="quiet" aria-label={`Remove condition ${i + 1}`} onClick={() => setConditions((list) => list.filter((_, k) => k !== i))}>Remove</Small>}
              </div>
            ))}
            {conditions.length < 10 && <Small variant="quiet" onClick={() => setConditions((list) => [...list, ['', '=', '']])}>Add a condition</Small>}
          </div>
        )}
        {columns !== null && (<>
        <p className="m-0 text-[13px] text-ink-muted" aria-live="polite">
          {preview.state === 'counting' ? 'Counting…'
            : matches === null ? 'You may not read this Table, so it cannot be counted for you.'
            : matches === 0 ? 'Matches no rows, so there is nothing to fix.'
            : matches !== undefined ? `Matches ${rows(matches)}` : 'Choose a Table and conditions to see how many rows match.'}
        </p>
        <Label title="Title"><TextInput className={boxSize} name="title" required placeholder="For example: Buyer is blank" /></Label>
        <div className="grid grid-cols-2 items-start gap-3">
          <Label title="Severity">
            <Select className={boxSize} name="severity" defaultValue="Medium">{['High', 'Medium', 'Low'].map((s) => <option key={s}>{s}</option>)}</Select>
          </Label>
          <div className="grid content-start gap-1.5 text-[13px] text-ink-subtle">Owner
            <PersonField label="Owner" people={owners} me={me} value={owner} nobody="The ticket’s assignee" onChange={setOwner} />
          </div>
        </div>
        <Label title="How to fix (optional)"><TextArea className="!text-sm" name="how_to_fix" rows={2} /></Label>
        </>)}
        <div className="flex justify-end gap-2">
          <Small variant="quiet" onClick={close}>Cancel</Small>
          {columns !== null && <Button type="submit" variant="primary" className="min-h-8 !text-sm" disabled={!matches}>Save rule</Button>}
        </div>
      </fieldset>
    </form>
  )
}
