// Everything a person fills in, drawn one way: the new ticket, the edited request, and what each move asks.
import { PersonPicker, Field, Select, inputClasses, cx, TextArea, TextInput } from '@featherbase/ui-kit'
import { REPORT_FEEDBACK } from './report-feedback.ts'
import { configuredTypes, fields as builtIn, kindLabel, kinds, type ConfiguredField } from './ticket-words.ts'

/** A field's size here; the kit's Select adds the rest of its look. */
export const boxSize = 'min-h-9 !text-sm'
export const box = (className?: string) => inputClasses(cx(boxSize, className))
const area = cx(boxSize, '!min-h-20 !max-h-72')

/** What a type asks for when a ticket is raised or edited. */
export const fieldsOf = (kind: string): ConfiguredField[] => configuredTypes[kind]
  ? configuredTypes[kind]!.fields.filter((f) => !f.asked_by_action)
  : (builtIn[kind] ?? []).map(([name, label, type]) => ({ name, label, type: type ?? 'text', required: false }))
/** The types a new ticket may be, or one that is `now`. Feedback on a report is raised from the report. */
export const typesFor = (now?: string): string[] => [...new Set([
  ...Object.keys(kinds).filter((k) => k !== REPORT_FEEDBACK), ...Object.values(configuredTypes).filter((t) => t.enabled !== false).map((t) => t.key), ...(now ? [now] : []),
])]
export function TypeSelect({ value, onChange }: { value: string; onChange: (kind: string) => void }) {
  return <Select value={value} onChange={(e) => onChange(e.target.value)} className={boxSize} data-testid="type-select">{typesFor(value).map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}</Select>
}
/** A person in a form: anyone who can sign in, by the platform's own picker. `id` and the rest come from the Field it is in. */
export function PersonBox({ name, label, value, placeholder, onChange, ...given }: { name: string; label: string; value: string; placeholder?: string; onChange: (id: string) => void; id?: string; 'aria-describedby'?: string }) {
  return <PersonPicker name={name} label={label} placeholder={placeholder} value={value || null} onChange={(id) => onChange(id ?? '')} floating className={box()} inputProps={{ ...given, 'data-testid': `field-${name}` }} />
}
export function Fields({ fields, values, onChange, focus }: { fields: ConfiguredField[]; values: Record<string, string>; onChange: (name: string, value: string) => void; focus?: boolean }) {
  return fields.map((f, i) => {
    const value = values[f.name] ?? '', set = (next: string) => onChange(f.name, next), own = { value, required: f.required, autoFocus: focus && i === 0, name: f.name, 'data-testid': `field-${f.name}` }
    const options = f.type === 'choice' && !f.options ? (f.choices ?? []).map((c) => ({ value: c, label: c })) : f.options
    if (f.type === 'person') return <Field key={f.name} label={f.label}><PersonBox name={f.name} label={f.label} value={value} onChange={set} /></Field>
    return (
      <Field key={f.name} label={f.required || /optional/.test(f.label) || fields.every((x) => !x.required) ? f.label : `${f.label} (optional)`}>
        {options || f.type === 'choice' || f.type === 'link' ? (
          <Select {...own} onChange={(e) => set(e.target.value)} className={boxSize}>{!f.value && <option value="">Choose…</option>}{(options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>
        ) : f.type === 'long text' ? <TextArea {...own} rows={3} onChange={(e) => set(e.target.value)} className={area} />
          : <TextInput {...own} type={({ date: 'date', email: 'email', url: 'url', 'datetime-local': 'datetime-local' } as Record<string, string>)[f.type] ?? 'text'} onChange={(e) => set(e.target.value)} className={boxSize} />}
      </Field>)
  })
}
export const startValues = (fields: ConfiguredField[]) => Object.fromEntries(fields.filter((f) => f.value).map((f) => [f.name, f.value!]))
