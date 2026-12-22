import type { QueryClient } from '@tanstack/react-query'

/** #1671: a record's read (`['doc', table, row]`) is not repeated on its own when the window comes back into focus or
 *  the network comes back. Several parts of an open page read the same record, and a repeat by any of them would put
 *  someone else's version over what the form holds, without a question. The record's watch (`useChangedElsewhere`)
 *  reads it at those moments instead, and the form offers their version with its notice. */
export function holdRowReads(client: QueryClient): QueryClient {
  client.setQueryDefaults(['doc'], { refetchOnWindowFocus: false, refetchOnReconnect: false })
  return client
}
