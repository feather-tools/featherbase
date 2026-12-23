import { useQuery } from '@tanstack/react-query'
import type { Backlink, Connection } from '@featherbase/ui-kit'
import { api } from './api'

// Relational navigation (#100): client hooks over the server's derived
// reverse-reference map. A connection's
// `filters` are ready to drop into /admin/$table?filters= as-is.

export type Filter = [string, string, unknown]

export type { Backlink, Connection } from '@featherbase/ui-kit'

/** The one query for a row's counted backlinks. */
export function connectionsQuery(table: string, name: string) {
  return {
    queryKey: ['connections', table, name],
    queryFn: () =>
      api.get<{ connections: Connection[] }>(
        `/api/table/${encodeURIComponent(table)}/${encodeURIComponent(name)}:connections`,
      ),
  }
}

export function useConnections(table: string, name: string, enabled = true) {
  return useQuery({
    ...connectionsQuery(table, name),
    enabled: enabled && Boolean(table) && Boolean(name) && name !== 'new',
  })
}

export function useBacklinks(table: string, enabled: boolean) {
  return useQuery({
    queryKey: ['backlinks', table],
    enabled: enabled && Boolean(table),
    staleTime: 60_000,
    queryFn: () =>
      api.get<{ backlinks: Backlink[]; holders?: string[] }>(`/api/table/${encodeURIComponent(table)}:backlinks`),
  })
}
