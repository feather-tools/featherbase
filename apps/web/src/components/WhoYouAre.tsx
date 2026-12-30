import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button, ChoiceChip, Field, Notice, Segmented, TextInput, raisedClasses } from '@featherbase/ui-kit'
import { ApiError, firstSignIn, type Colleague, type Introduction, type SignedIn } from '../lib/api'

// #1213: someone new says who they are before their account is made, for whoever gives them access. Two of the boxes help
// them write it: a company somebody already wrote, and the people here, several of them, by three letters of a name.

const THEY_ARE = (['Consultant', 'Vendor', 'New Joiner'] as const).map((value) => ({ value, label: value }))
const MOST_TOLD = 5
const OPTION = 'flex w-full cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left text-sm hover:bg-fill aria-selected:bg-fill'

/** What to show under a box while somebody types in it: nothing before `least` letters, and closed by Escape or a choice. */
function useSuggestions<T>(name: string, typed: string, least: number, look: (q: string) => Promise<T[]>) {
  const [closed, setClosed] = useState(false)
  // Asked once the typing rests, not at each letter.
  const [rested, setRested] = useState('')
  useEffect(() => { const timer = setTimeout(() => setRested(typed.trim()), 250); return () => clearTimeout(timer) }, [typed])
  const q = rested, wanted = q.length >= least && !closed
  const found = useQuery({ queryKey: ['first-sign-in', name, q.toLowerCase()], queryFn: () => look(q), enabled: wanted, retry: false, staleTime: 60_000, placeholderData: (before) => before })
  return { open: wanted && found.data !== undefined, options: found.data ?? [], close: () => setClosed(true), reopen: () => setClosed(false), failed: wanted && found.isError }
}

export function WhoYouAre({ email, onDone, onBack }: { email: string | null; onDone: (user: SignedIn) => void; onBack: () => void }) {
  const [theyAre, setTheyAre] = useState<Introduction['they_are']>('Consultant')
  const [company, setCompany] = useState('')
  const [told, setTold] = useState<Colleague[]>([])
  const [blank, setBlank] = useState(false)
  const send = useMutation({ mutationFn: firstSignIn.notStaff, onSuccess: onDone })
  const busy = send.isPending || send.isSuccess
  const problem = blank ? 'Say what you do.' : send.error && (send.error instanceof ApiError ? send.error.message : 'That did not go through. Please try again.')

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget), said = (name: string) => String(form.get(name) ?? '').trim()
    setBlank(!said('what_they_do'))
    if (said('what_they_do')) send.mutate({ they_are: theyAre, what_they_do: said('what_they_do'), place: said('place'), told: told.map((one) => one.id), ...(theyAre === 'New Joiner' ? {} : { company: company.trim() }) })
  }

  return (
    <form className="space-y-4" onSubmit={submit} data-testid="who-you-are">
      <div>
        <h1 className="text-base font-semibold text-ink">Tell Us Who You Are</h1>
        <p className="mt-1 text-sm text-ink-muted">So that whoever lets you in knows you.{email && <> <b className="font-medium text-ink wrap-anywhere">{email}</b></>}</p>
      </div>
      {problem && <Notice tone="negative">{problem}</Notice>}
      <Segmented label="I am a" options={THEY_ARE} value={theyAre} onChange={setTheyAre} />
      <Field label="What you do"><TextInput name="what_they_do" maxLength={140} placeholder="Such as: data engineer" autoFocus /></Field>
      {theyAre !== 'New Joiner' && <CompanyBox value={company} onChange={setCompany} />}
      <Field label="Store or office you work with"><TextInput name="place" maxLength={140} placeholder="Such as: Lakeside, or Head Office" /></Field>
      <PeopleBox picked={told} onChange={setTold} />
      <Button type="submit" variant="primary" block loading={busy} disabled={busy}>Send and Continue</Button>
      <Button variant="quiet" block disabled={busy} onClick={onBack}>Back</Button>
    </form>
  )
}

function CompanyBox({ value, onChange }: { value: string; onChange: (company: string) => void }) {
  const list = useId(), box = useRef<HTMLDivElement>(null), { open, options, close, reopen } = useSuggestions('companies', value, 2, firstSignIn.companies)
  const others = options.filter((company) => company !== value.trim())
  const shown = open && others.length > 0
  return (
    <div ref={box}>
      <Field label="Your company"><TextInput value={value} maxLength={140} placeholder="Start typing" autoComplete="off" role="combobox" aria-expanded={shown} aria-controls={list}
        onChange={(e) => { reopen(); onChange(e.target.value) }} onKeyDown={(e) => { if (e.key === 'Escape') close() }} /></Field>
      {shown && <div id={list} role="listbox" aria-label="Companies" className={raisedClasses('mt-1 p-1')}>
        {others.map((company) => <button key={company} type="button" role="option" aria-selected={false} className={OPTION} onClick={() => { onChange(company); close(); box.current?.querySelector('input')?.focus() }}>{company}</button>)}
      </div>}
    </div>
  )
}

function PeopleBox({ picked, onChange }: { picked: Colleague[]; onChange: (people: Colleague[]) => void }) {
  const [typed, setTyped] = useState('')
  const list = useId(), { open, options, close, reopen, failed } = useSuggestions('people', typed, 3, firstSignIn.people)
  const has = (one: Colleague) => picked.some((each) => each.id === one.id), full = picked.length >= MOST_TOLD
  const toggle = (one: Colleague) => onChange(has(one) ? picked.filter((each) => each.id !== one.id) : [...picked, one])
  return (
    <div>
      <Field label="People who should know about your account" hint={full ? `That is ${MOST_TOLD}, the most you can pick.` : 'Pick one or more. They are told that you asked for an account.'}>
        <TextInput value={typed} placeholder="Type three letters of a name" autoComplete="off" role="combobox" aria-expanded={open} aria-controls={list}
          onChange={(e) => { reopen(); setTyped(e.target.value) }}
          onKeyDown={(e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter' && typed.trim()) { e.preventDefault(); const [only] = options; if (open && options.length === 1 && only && !has(only) && !full) { toggle(only); setTyped('') } } }} />
      </Field>
      {failed && <p role="alert" className="mt-1 text-xs text-negative">The names could not be read. You can go on without.</p>}
      {open && <div id={list} role="listbox" aria-label="People" aria-multiselectable className={raisedClasses('mt-1 p-1')}>
        {options.map((one) => <button key={one.id} type="button" role="option" aria-selected={has(one)} disabled={full && !has(one)} className={`${OPTION} disabled:opacity-40`} onClick={() => toggle(one)}>
          <input type="checkbox" readOnly tabIndex={-1} checked={has(one)} aria-hidden className="pointer-events-none" />
          <span className="min-w-0"><span className="font-medium text-ink">{one.name}</span>{one.does && <span className="ml-1.5 text-[13px] text-ink-muted">{one.does}</span>}</span>
        </button>)}
        {!options.length && <p className="px-2.5 py-1.5 text-sm text-ink-muted">Nobody here has that name.</p>}
      </div>}
      {picked.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5" data-testid="told">{picked.map((one) => <ChoiceChip key={one.id} picked onToggle={() => toggle(one)}>{one.name}</ChoiceChip>)}</div>}
    </div>
  )
}
