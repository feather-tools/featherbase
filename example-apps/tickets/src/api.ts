// How the page reads and writes: only through the reads and actions the app's server module declares (server.ts), by
// the platform's app client. Every change names the version of the ticket it was made to, so nobody writes over another.
import { ApiError, appClient } from '@featherbase/sdk'
import { pageCalls, type RowPersonLabel } from '@featherbase/ui-kit'
import manifest from '../featherbase.json'

export const client = appClient('tickets', manifest.version, { storedSignIn: true })
export const TICKET = 'tickets.ticket'
/** Where a private ticket's words are kept: read by its raiser, its assignee, support and whoever it is shared with. */
export const REQUEST = 'tickets.request'

export type Ticket = {
  row_id: string
  title: string
  kind: string
  ticket_state: string
  assigned_to?: string | null
  public_update?: string | null
  urgent?: boolean | null
  created_at: string
  updated_at: string
  /** Whose ticket it is; `created_by`: who raised it, somebody else where it was raised for them. */
  owner: string
  created_by?: string | null
  /** The ticket it sits under, and on a parent how many sit under it. */
  parent_ticket?: string | null
  sub_tickets?: { count: number; open: number }
}
export type Person = { row_id: string; full_name: string }
export type Session = {
  user: { row_id: string; full_name?: string }
  capabilities: { support: boolean; verify: boolean; fulfill: boolean; assignable?: boolean; /** Raises a ticket for someone else, and changes who raised one. */ change_raiser?: boolean }
  /** Somebody is named in the settings to handle tickets. */
  staffed?: boolean
  /** Whom support may assign a ticket to. */
  people?: Person[]
  /** They may open Tickets' settings in the Admin. */
  canManage?: boolean
}
export type RecordData = Record<string, unknown>
export type Moves = { start: boolean; hold?: boolean; resolve: boolean; reopen: boolean; cancel?: boolean }
export type Detail = {
  ticket: Ticket
  /** Only for whoever may read them. */
  details?: RecordData
  private?: boolean
  involved?: boolean
  events: RecordData[]
  privateEvents?: RecordData[]
  moveHistory?: RecordData[]
  originalHistory?: RecordData[]
  sharing?: RecordData[]
  verification?: RecordData
  approval?: RecordData
  capabilities?: Record<string, boolean>
  labels?: RecordData
  actions?: unknown
  moves?: Moves
  handOver?: Person[]
  parent?: Ticket
  children?: Ticket[]
  rules?: unknown
  ruleTables?: string[]
  coveredRows?: unknown
  coveredRowsSetup?: string
  names?: Record<string, string>
}
export const read = <T,>(name: string, payload: Record<string, unknown> = {}): Promise<T> =>
  client.read<{ answer: T } | T>(name, payload).then((all) => (all && typeof all === 'object' && 'answer' in all ? all.answer : all) as T)
export const act = (name: string, payload: Record<string, unknown>) => client.act<{ ticket: Ticket }>(name, payload)
/** The app was upgraded since this page was opened: only opening the page again helps. */
export const outOfDate = (error: unknown) => error instanceof ApiError && /was upgraded/.test(error.message)
export const changedMeanwhile = (error: unknown) => error instanceof ApiError && !outOfDate(error) && (error.status === 409 || /changed; reload/.test(error.message))

/** Which of these people an email reaches: they sign in, are not a built-in account, and have an address. Somebody whose
 *  record this viewer may not read that far is left out, so that nothing is claimed that is not known. */
export const reached = async (ids: string[]): Promise<Set<string>> => {
  if (!ids.length) return new Set()
  const asked = new URLSearchParams({ filters: JSON.stringify([['row_id', 'in', ids]]), fields: '["row_id","email","enabled","built_in"]', limit_page_length: String(ids.length) })
  const { data } = await pageCalls.get<{ data: { row_id: string; email?: string | null; enabled?: boolean; built_in?: boolean }[] }>(`/api/table/Person?${asked}`).catch(() => ({ data: [] }))
  return new Set(data.filter((p) => p.enabled && p.built_in === false && p.email?.trim()).map((p) => p.row_id))
}

/** Who a person is, in the platform's words: the same line as everywhere. */
export type Described = { id: string; name: string; label?: Parameters<typeof RowPersonLabel>[0]['person']['label'] }
export const describe = async (ids: string[]) =>
  (await pageCalls.post<{ people: Record<string, Described> }>('/api/people/labels', { ids })).people

/** Whether a ticket has files, so that the page shows no empty box for them. */
export const hasFiles = async (table: string, row: string) =>
  (await pageCalls.get<{ files: unknown[] }>(`/api/files/${encodeURIComponent(table)}/${encodeURIComponent(row)}`)).files.length > 0
/** Who last changed a ticket's title, for the message when two people did at once. */
export async function lastToRename(row: string): Promise<string> {
  type Change = { created_at: string; author_name: string; data: { changed?: [string, unknown, unknown][] } }
  const all = await pageCalls.get<{ versions: Change[] }>(`/api/activity/${encodeURIComponent(TICKET)}/${encodeURIComponent(row)}`).then((a) => a.versions, () => [])
  return all.filter((c) => c.data?.changed?.some(([name]) => name === 'title')).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.author_name || 'Someone'
}
export const failed = (error: unknown) => outOfDate(error) ? 'Tickets was updated since you opened it. Reload the page to go on.' : (error as Error | null)?.message || 'That did not go through. Try again.'
/** Tickets' own settings in the Admin: who supports, who is assigned work, who approves. */
export const SETTINGS_HREF = `/featherbase/admin/table/app-setting?filters=${encodeURIComponent(JSON.stringify([['app', '=', 'tickets']]))}`
