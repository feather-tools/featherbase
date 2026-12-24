import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { tableHref } from 'shared'
import { Button, Card, Field, Notice, PageHeader, RecordLink, Sentence, TABLE_CLASSES, TextInput, buttonClasses, cellClasses, countedLabel, fmtCount, headCellClasses, sentenceText, useToast, type SentencePart } from '@featherbase/ui-kit'
import { api, listResource } from '../lib/api'
import { usePageTitle } from '../lib/page-title'

// #1765: a System Manager removes an app that is switched off, for good. The server works out what goes, what stays and
// what stands in the way (its app-removal.ts); this page shows that and has the app's name typed to confirm it.

interface Preview {
  name: string
  title: string
  version: string | null
  planId: string
  blockers: SentencePart[][]
  tables: { table: string; label: string; rows: number }[]
  goes: { what: string; count: number }[]
  roles: { role: string; people: number }[]
  jobs: string[]
  changes: { table: string; column: string; rows: number; becomes: 'empty' | 'text' | 'gone' }[]
  stays: { what: string; why: string }[]
}

const rowsWord = (n: number) => `${fmtCount(n)} ${n === 1 ? 'row' : 'rows'}`

/** The kinds whose own name says too little to a reader, one and many. */
const IN_WORDS: Record<string, [string, string]> = {
  Version: ['entry in change history', 'entries in change history'],
  "Comment's link to a ticket": ['link from a comment to a ticket', 'links from comments to tickets'],
}
const counted = ({ what, count }: { what: string; count: number }) =>
  `${fmtCount(count)} ${IN_WORDS[what]?.[count === 1 ? 0 : 1] ?? countedLabel(what, count).toLowerCase()}`

const heldBy = (people: number) => (people === 0 ? 'nobody holds' : people === 1 ? '1 person holds' : `${fmtCount(people)} people hold`)

const CHANGE = {
  empty: (column: string, rows: number) => `The link in ${column} is emptied in ${rowsWord(rows)}`,
  text: (column: string, rows: number) => `The link in ${column} becomes plain text in ${rowsWord(rows)}`,
  gone: (column: string) => `The column ${column} goes`,
}

/** A Table by its name, opening its list. */
const TableName = ({ name, canOpen }: { name: string; canOpen: boolean }) => <RecordLink table="Table" rowId={name} name={name} href={tableHref(name)} canOpen={canOpen} />

const RoleName = ({ role }: { role: string }) => <RecordLink table="Role" rowId={role} name={role} />

/** What stays, as the server words it, with a role in it as a link. */
function Staying({ what }: { what: string }) {
  const role = /^The role (.+)$/.exec(what)?.[1]
  return role ? <>The role <RoleName role={role} /></> : <>{what}</>
}

/** A thing and what is said of it, one to a line. */
function Line({ what, children }: { what: ReactNode; children: ReactNode }) {
  return <p><strong className="font-semibold">{what}</strong> <span className="text-ink-muted">{children}</span></p>
}

function WhatHappens({ preview }: { preview: Preview }) {
  const { name, tables, roles, jobs, changes, stays } = preview
  // Links to the jobs' records: the preview gives only their titles. An app's jobs run methods named after it.
  const jobRecords = useQuery({
    queryKey: ['app-removal-jobs', name],
    queryFn: () => listResource<{ row_id: string; title: string | null; method: string }>('Scheduled Job', { filters: [['method', 'like', `${name}.%`]], fields: ['row_id', 'title', 'method'] }),
    enabled: jobs.length > 0,
  })
  // Asked afresh, so a Table of the app that was just switched off is not a link.
  const open = useQuery({
    queryKey: ['navigable-tables'],
    queryFn: () => api.get<{ tables: string[] }>('/api/navigable_tables'),
    enabled: changes.length > 0,
    gcTime: 0,
  })
  // Roles, who holds them and jobs are named below, so they are not counted here too.
  const named: Record<string, number> = { Role: roles.length, 'Has Role': roles.reduce((n, r) => n + r.people, 0), 'Scheduled Job': jobs.length }
  const others = preview.goes.filter((g) => g.count !== named[g.what])
  return (
    <>
      <Card title="What Goes">
        <div className="space-y-2 p-4 text-sm text-ink">
          {tables.length > 0 && (
            <table className={TABLE_CLASSES}>
              <thead><tr>
                <th scope="col" className={headCellClasses({ first: true })}>Table</th>
                <th scope="col" className={headCellClasses({ kind: 'count', last: true })}>Rows</th>
              </tr></thead>
              <tbody>{tables.map((t) => (
                <tr key={t.table} className="group">
                  <td className={cellClasses({ density: 'compact', first: true })}>{t.label}</td>
                  <td className={cellClasses({ kind: 'count', density: 'compact', last: true })}>{fmtCount(t.rows)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
          {others.length > 0 && <p>With them: {others.map(counted).join(', ')}.</p>}
          {roles.length + jobs.length > 0 && (
            <p>
              {roles.map((r) => <span key={r.role}>The role <RoleName role={r.role} />, which {heldBy(r.people)}. </span>)}
              {jobs.map((job, i) => {
                const record = jobRecords.data?.data.find((r) => (r.title ?? r.method) === job)
                return <span key={i}>The job {record ? <RecordLink table="Scheduled Job" rowId={record.row_id} name={job} /> : job}. </span>
              })}
            </p>
          )}
          {tables.length + others.length + roles.length + jobs.length === 0 && <p>The app itself. It holds nothing else.</p>}
        </div>
      </Card>
      {changes.length > 0 && (
        <Card title="What Changes">
          <div className="space-y-1 p-4 text-sm text-ink">
            {changes.map((c) => (
              <Line key={`${c.table}.${c.column}`} what={<TableName name={c.table} canOpen={open.data?.tables.includes(c.table) ?? false} />}>
                {CHANGE[c.becomes](c.column, c.rows)}
              </Line>
            ))}
          </div>
        </Card>
      )}
      <Card title="What Stays">
        <div className="space-y-1 p-4 text-sm text-ink">
          {stays.map((s) => <Line key={s.what} what={<Staying what={s.what} />}>{s.why}</Line>)}
          <Line what={<>The <TableName name="Access Log" canOpen /></>}>It keeps who removed this app, and when</Line>
        </div>
      </Card>
    </>
  )
}

/** The name to type and the two buttons. */
function Confirm({ preview, busy, onRemove, onCancel }: { preview: Preview; busy: boolean; onRemove: () => void; onCancel: () => void }) {
  const [typed, setTyped] = useState('')
  return (
    <div className="space-y-5">
      <Field label={`Type ${preview.name} to confirm`}>
        <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} disabled={busy} autoComplete="off" autoCapitalize="none" spellCheck={false} />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="danger" loading={busy} disabled={typed !== preview.name} onClick={onRemove}>Remove {preview.title} And Its Data</Button>
        <Button disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

/** Brings what was just said into view, for the keyboard and a screen reader too. */
const focusIt = (el: HTMLElement | null) => el?.focus()

export function RemoveApp({ name }: { name: string }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()
  const back = { to: '/featherbase/admin/apps', search: { app: name } } as const
  // Never read again behind the reader's back: what they confirm is what they read.
  const removal = {
    queryKey: ['app-removal', name],
    queryFn: () => api.post<Preview>('/api/preview_app_removal', { name }),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  }
  const preview = useQuery(removal)
  // A removal goes on when the person leaves the page: they are told how it ended, and stay where they are.
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => { here.current = false }
  }, [])
  // The app's title until the preview gives it, and when there is none.
  const apps = useQuery({ queryKey: ['apps'], queryFn: () => api.get<{ catalog: { name: string; title: string }[] }>('/api/apps') })
  const title = preview.data?.title ?? apps.data?.catalog.find((app) => app.name === name)?.title ?? name
  usePageTitle(`Remove ${title}`)
  const [said, setSaid] = useState<{ changed: true } | { changed: false; reason: string } | null>(null)
  // The app is in the frame, the lists and the Tables' details; all but this page's preview are read again.
  const refreshTheRest = () => client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'app-removal' })
  const remove = useMutation({
    mutationFn: async (seen: Preview) => {
      setSaid(null)
      try {
        await api.post('/api/remove_app', { name, planId: seen.planId, confirm: name })
      } catch (error) {
        const reason = (error as Error).message
        // A fresh preview says whether anything changed; the refusal's words, or a lost connection, can't.
        // With no preview (the app is gone or on, the server can't be reached) the reason for that is what is shown.
        const now = await client.fetchQuery({ ...removal, staleTime: 0 }).catch((why: Error) => why)
        if (now instanceof Error) {
          if (here.current) return
          await refreshTheRest()
          toast({ tone: 'negative', message: `Can't tell whether ${seen.title} was removed. ${now.message}` })
        } else if (!here.current) toast({ tone: 'negative', message: `${seen.title} was not removed. ${reason}` })
        else setSaid(now.planId === seen.planId && !now.blockers.length ? { changed: false, reason } : { changed: true })
        return
      }
      await refreshTheRest()
      if (here.current) await navigate({ ...back, replace: true })
      toast({ tone: 'positive', message: `${seen.title} was removed, with its data.` })
    },
  })

  const data = preview.isError ? undefined : preview.data
  const toApps = <Link {...back} className={buttonClasses()}>Back To Apps</Link>
  const lookAgain = (label: string, variant?: 'primary') =>
    <Button variant={variant} loading={preview.isFetching} onClick={() => { setSaid(null); void preview.refetch() }}>{label}</Button>
  return (
    <div className="space-y-5" data-testid="remove-app-page">
      <PageHeader title={`Remove ${title}`} count={data && <>{data.version && `Version ${data.version} · `}Switched off</>} />
      {preview.isPending && <p role="status" className="text-sm text-ink-muted">Working out what goes and what stays…</p>}
      {said?.changed && (
        <div tabIndex={-1} ref={focusIt} className="rounded-control focus-visible:outline-2 focus-visible:outline-focus">
          <Notice tone="caution"><strong className="font-semibold">Something changed since this page was read, so nothing was removed.</strong>{data && !data.blockers.length && ' This is what removing it does now.'}</Notice>
        </div>
      )}
      {preview.isError && (
        <>
          <Notice tone="negative">{preview.error.message}</Notice>
          <div className="flex flex-wrap justify-end gap-2">{lookAgain('Try Again')}{toApps}</div>
        </>
      )}
      {data && data.blockers.length > 0 && (
        <>
          <Notice tone="caution">
            <strong className="font-semibold">{title} can't be removed yet</strong>
            {data.blockers.map((b) => (
              <p key={sentenceText(b)}>
                <Sentence parts={b} renderRecord={({ table, row, name, canOpen = false }) => table === 'Table'
                  ? <TableName name={name} canOpen={canOpen} />
                  : <RecordLink table={table} rowId={row} name={name} canOpen={canOpen} />} />
              </p>
            ))}
          </Notice>
          <div className="flex flex-wrap justify-end gap-2">{lookAgain('Check Again', 'primary')}{toApps}</div>
        </>
      )}
      {data && !data.blockers.length && (
        <>
          <Notice tone="negative"><strong className="font-semibold">This deletes {rowsWord(data.tables.reduce((n, t) => n + t.rows, 0))} for good.</strong> It can't be undone. Nothing has been changed yet.</Notice>
          <WhatHappens preview={data} />
          {said?.changed === false && <Notice tone="negative"><strong className="font-semibold">Nothing was removed.</strong> {said.reason}</Notice>}
          {/* A new preview empties the name box. */}
          <Confirm key={data.planId} preview={data} busy={remove.isPending} onRemove={() => remove.mutate(data)} onCancel={() => void navigate(back)} />
        </>
      )}
    </div>
  )
}
