import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Notice } from '@featherbase/ui-kit'
import { api } from '../lib/api'

/**
 * #1772: the actions an app declares on this record's Table, for the person looking: only those their level (or an
 * exception of their own) lets them use, and only while the record is at a step the action is for. The server
 * decides both; a button that is not offered would be refused anyway.
 */
export function RecordLevelActions({ table, row, updatedAt }: { table: string; row: string; updatedAt?: string }) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const { data } = useQuery({
    queryKey: ['record-level-actions', table, row, updatedAt],
    queryFn: () => api.get<{ actions: { app: string; action: string; label: string }[] }>(`/api/app_rights/record_actions/${encodeURIComponent(table)}/${encodeURIComponent(row)}`),
  })
  if (!data?.actions.length && !refusal) return null
  const run = async (app: string, action: string) => {
    setBusy(action)
    setRefusal(null)
    try {
      await api.post(`/api/app_actions/${encodeURIComponent(app)}/${encodeURIComponent(action)}`, { idempotencyKey: crypto.randomUUID(), payload: { row } })
      await queryClient.invalidateQueries()
    } catch (error) {
      setRefusal(error instanceof Error ? error.message.replace(/^\d+ \w+: /, '') : 'That did not go through. Try again.')
    } finally {
      setBusy(null)
    }
  }
  return (
    <>
      {(data?.actions ?? []).map((offered, i) => (
        <Button key={offered.action} variant={i === 0 ? 'primary' : 'secondary'} data-testid={`level-action-${offered.action}`}
          disabled={busy !== null} loading={busy === offered.action} onClick={() => run(offered.app, offered.action)}>{offered.label}</Button>
      ))}
      {refusal && <div role="status" className="basis-full" data-testid="level-action-refused"><Notice tone="negative">{refusal}</Notice></div>}
    </>
  )
}
