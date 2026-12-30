import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button, Notice, RecordLink, TextInput } from '@featherbase/ui-kit'
import { ApiError, myDetails } from '../lib/api'

/** #1213: what is known of somebody who has just connected their account, once. What is not right they correct in place, and
 *  it goes as a ticket with the old and the new. Nothing here holds them up: what cannot be read is left out. */
export function CheckMyDetails({ service, onDone }: { service: string; onDone: () => void }) {
  const known = useQuery({ queryKey: ['my-details'], queryFn: myDetails.read, retry: false, gcTime: 0 })
  const [edits, setEdits] = useState<Record<string, string>>()
  const send = useMutation({ mutationFn: myDetails.correct })
  const details = known.data?.details ?? []
  const unread = known.isError || known.data?.details.length === 0
  useEffect(() => { if (unread) onDone() }, [unread]) // eslint-disable-line react-hooks/exhaustive-deps -- once, whatever the parent draws
  const changed = Object.fromEntries(Object.entries(edits ?? {}).filter(([name, value]) => value.trim() && value.trim() !== details.find((d) => d.name === name)?.value))
  const some = Object.keys(changed).length > 0

  if (!known.data || unread) return <p className="text-sm text-ink-muted">Loading…</p>
  if (send.isSuccess) return (
    <div className="space-y-4" data-testid="details-sent">
      <h1 className="text-base font-semibold text-ink">Sent to HR</h1>
      <p className="text-sm text-ink-muted">It is ticket <RecordLink table="tickets.ticket" rowId={send.data.ticket} name={send.data.ticket} />. You can follow it in Tickets.</p>
      <Button variant="primary" block onClick={onDone} autoFocus>Continue</Button>
    </div>
  )
  return (
    <form className="space-y-4" data-testid="my-details" onSubmit={(e) => { e.preventDefault(); if (some) send.mutate(changed) }}>
      <div>
        <h1 className="text-base font-semibold text-ink">Is This You, and Is It Right?</h1>
        <p className="mt-1 text-sm text-ink-muted">Your account is connected. This is what {service} has about you.</p>
      </div>
      {send.error && <Notice tone="negative">{send.error instanceof ApiError ? send.error.message : 'That did not go through. Please try again.'}</Notice>}
      <dl className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2.5 text-sm">
        {details.map((detail) => <div key={detail.name} className="contents">
          <dt className="text-ink-muted" id={`detail-${detail.name}`}>{detail.label}</dt>
          <dd className="m-0 min-w-0 font-medium text-ink wrap-anywhere">{edits && detail.correctable
            ? <TextInput aria-labelledby={`detail-${detail.name}`} maxLength={140} value={edits[detail.name] ?? detail.value} onChange={(e) => setEdits({ ...edits, [detail.name]: e.target.value })} />
            : detail.value}</dd>
        </div>)}
      </dl>
      {edits ? <>
        <p className="text-xs text-ink-muted">Change what is not right. HR sees the old and the new, and puts it right in {service}.</p>
        <Button type="submit" variant="primary" block loading={send.isPending} disabled={!some || send.isPending}>Send to HR and Continue</Button>
        <Button variant="quiet" block disabled={send.isPending} onClick={() => { setEdits(undefined); send.reset() }}>Cancel</Button>
      </> : <>
        <Button variant="primary" block onClick={onDone}>Yes, It Is Right</Button>
        {known.data.correctable && <Button variant="secondary" block onClick={() => setEdits({})}>Something Is Not Right</Button>}
      </>}
    </form>
  )
}
