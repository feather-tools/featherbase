// #1806 (ADR 0036): what a row's page offers beyond the row's values, over /mcp: the row and Table actions the
// server registers (retire, reactivate, submit, rename, bulk edit), what surrounds a row (history, comments, who
// it is assigned to, tags, files, shares), and commenting, assigning, tagging, following and sharing. Each call
// is the route the page itself uses, with the caller's token (ADR 0021).
import * as z from 'zod'
import { AppError } from './errors'
import { FOLLOW_MODES } from './conversation'
import { ADDS, ALTERS, ALTERS_AGAIN, READS, tablePath, type Api, type Json, type RegisterTool } from './mcp-common'

const tableArg = z.string().min(1).describe('The Table\'s name, as list_tables gives it')
const idArg = z.string().min(1).describe('The row\'s id (row_id)')
const rowPath = (table: string, id: string) => `${tablePath(table)}/${encodeURIComponent(id)}`
const about = (table: string, id: string) => `${encodeURIComponent(table)}/${encodeURIComponent(id)}`

/** How much of a row's history and conversation one answer carries, newest kept. */
export const MCP_CONTEXT_DEFAULT = 20
export const MCP_CONTEXT_CAP = 100

type Listed = { action: string; effect: 'read' | 'write'; description: string }
type Actions = { row: Listed[]; collection: Listed[] }
type Share = { id: string; person: string; may: string; ends_on: string | null }

/** Table actions these tools do not run. Importing has tools of its own, which make checks the bare action does
 *  not (mcp-table-tools.ts). Purge deletes rows and their history for good, and the one thing that guards it is a
 *  confirmation, which an agent would give itself: it stays with the person. */
const OWN_TOOL: Readonly<Record<string, string>> = {
  import: 'Use check_import and run_import for this: they check the file first',
  'import-revert': 'Use undo_import for this',
  purge: 'Deleting rows for good with their history is for your person to do on the screen. Use delete_row, which keeps the row so that it can come back',
}

/** A read action takes its arguments in the address, where a list or an object travels as JSON. */
function asQuery(args: Json): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(args)) if (value !== undefined && value !== null) query.set(key, typeof value === 'string' ? value : JSON.stringify(value))
  const text = query.toString()
  return text ? `?${text}` : ''
}

/** A tool answers with an object; an action may answer with a list or a plain value. */
const answer = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? value as Json : { result: value })

export function registerRecordTools(tool: RegisterTool, api: Api) {
  const actionsOf = (table: string) => api('GET', `${tablePath(table)}:actions`) as unknown as Promise<Actions>

  tool('list_table_actions',
    'What can be done with a Table\'s rows beyond adding, changing and deleting them: actions on one row (retire it, bring it back, submit, cancel, rename) '
    + 'and on the Table as a whole (count and sum, change or delete many rows at once). Each says whether it only reads or writes, and what it expects. '
    + 'Run one with run_table_action. Whether you may run one on a given row is in get_row_context.',
    { table: tableArg }, READS,
    async ({ table }) => {
      const { row, collection } = await actionsOf(table)
      return { row_actions: row, table_actions: collection.filter((a) => !Object.hasOwn(OWN_TOOL, a.action)) }
    })

  tool('run_table_action',
    'Run one of the actions list_table_actions gives: on one row (pass id) or on the Table as a whole (no id), under the same rules as on the row\'s page. '
    + 'delete_row takes a row out of use and keeps it with its history; action "reactivate" brings it back. Action "retire" does the same with a reason, args { reason }, which is kept with it. '
    + 'An action that only reads changes nothing. Ask your person before one that deletes.',
    {
      table: tableArg,
      action: z.string().min(1).describe('The action\'s name, e.g. "retire"'),
      id: idArg.optional().describe('The row\'s id, for an action on one row; leave out for an action on the Table'),
      args: z.record(z.string(), z.unknown()).optional().describe('What the action expects, as its description says'),
    }, ALTERS_AGAIN,
    async ({ table, action, id, args }) => {
      if (id === undefined && Object.hasOwn(OWN_TOOL, action)) throw new AppError('ValidationError', OWN_TOOL[action]!)
      const listed = await actionsOf(table)
      const known = (id === undefined ? listed.collection : listed.row).find((a) => a.action === action)
      const path = `${id === undefined ? tablePath(table) : rowPath(table, id)}:${encodeURIComponent(action)}`
      // An action the server does not list is sent as a change, so the API refuses it in its own words.
      return answer(known?.effect === 'read' ? await api('GET', path + asQuery(args ?? {})) : await api('POST', path, args ?? {}))
    })

  tool('get_row_context',
    'What a row\'s page shows beside its values, for a row you can open: "may" (what you may do with it now: write, delete, retire, reactivate, assign, tag, comment), '
    + 'who it is assigned to, its tags, its files, who it is shared with, whether you follow it, its comments and its history (who changed what). '
    + '"agent" on a comment or a change names the agent that made it, and "edited" on a comment says who else changed its words since. Where an app describes the row, "app" holds what it says. '
    + `The newest ${MCP_CONTEXT_DEFAULT} comments and changes unless limit says otherwise (at most ${MCP_CONTEXT_CAP}); the totals say how many there are. `
    + 'A part you may not see says so and the rest still answers.',
    { table: tableArg, id: idArg, limit: z.number().int().min(1).optional().describe(`How many comments and changes, newest kept, at most ${MCP_CONTEXT_CAP}`) }, READS,
    async ({ table, id, limit }) => {
      // The row is opened as the caller first: one they may not open answers nothing at all.
      const activity = (await api('GET', `/api/activity/${about(table, id)}`)) as { created: unknown; follow: unknown; comments: unknown[]; versions: unknown[] }
      const part = async <T>(read: () => Promise<T>): Promise<T | { refused: string }> => read().catch((error: { message?: string }) => ({ refused: String(error.message) }))
      const keep = Math.min(limit ?? MCP_CONTEXT_DEFAULT, MCP_CONTEXT_CAP)
      const described = await part(() => api('POST', `/api/records/${encodeURIComponent(table)}/describe`, { rows: [id], page: true })) as { facts?: unknown }
      return {
        may: await part(() => api('GET', `${rowPath(table, id)}:capabilities`)),
        assignees: await part(async () => (await api('GET', `/api/assignments/${about(table, id)}`)).assignees),
        tags: await part(async () => (await api('GET', `/api/tags/${about(table, id)}`)).tags),
        files: await part(async () => (await api('GET', `/api/files/${about(table, id)}`)).files),
        shares: await part(() => api('GET', `/api/shares/${about(table, id)}`)),
        follow: activity.follow,
        created: activity.created,
        comments: activity.comments.slice(-keep),
        comments_total: activity.comments.length,
        history: activity.versions.slice(-keep),
        history_total: activity.versions.length,
        ...(described.facts ? { app: described } : {}),
      } as Json
    })

  tool('find_people',
    'Find a person by part of their name or email address, to assign a row to them or share it with them. Returns each one\'s id and a line saying who they are.',
    { q: z.string().min(1).describe('Part of a name or an email address'), limit: z.number().int().min(1).max(20).optional() }, READS,
    ({ q, limit }) => api('GET', `/api/people/pick?${new URLSearchParams({ q, ...(limit ? { limit: String(limit) } : {}) })}`))

  tool('comment_on_row',
    'Add a comment to a row\'s conversation, as you: everyone who can open the row reads it, marked as written through you. '
    + 'To name someone so that they are told, write @[Full Name]; where find_people says "Known As (Full Name)", that is the name in brackets. @name on its own may reach nobody. Refused where you could not comment on the row\'s page.',
    { table: tableArg, id: idArg, text: z.string().min(1).describe('The comment') }, ADDS,
    ({ table, id, text }) => api('POST', tablePath('Comment'), { ref_table: table, ref_name: id, content: text }))

  tool('assign_row',
    'Assign a row to a person: it goes on their list of things to do and they are told. assign_to is the person\'s id (find_people) or their email address. '
    + 'An app may keep who has a row in its own way, which its screen shows (a ticket\'s Assigned To): where list_app_actions has an action that assigns, use that instead.',
    { table: tableArg, id: idArg, assign_to: z.string().min(1).describe('The person\'s id or email address'), description: z.string().optional().describe('What you ask of them') }, ADDS,
    ({ table, id, assign_to, description }) => api('POST', '/api/assign', { table, row_id: id, assign_to, ...(description ? { description } : {}) }))

  tool('tag_row',
    'Put a tag on a row, or take one off with remove. Tags are free words everyone who can open the row sees.',
    { table: tableArg, id: idArg, tag: z.string().min(1), remove: z.boolean().optional().describe('Take the tag off instead of putting it on') }, ALTERS,
    async ({ table, id, tag, remove }) => {
      if (remove) await api('DELETE', `/api/tags/${about(table, id)}/${encodeURIComponent(tag)}`)
      else await api('POST', '/api/tags', { table, row_id: id, tag })
      return { tags: (await api('GET', `/api/tags/${about(table, id)}`)).tags }
    })

  tool('follow_row',
    `Choose how much you hear about a row's conversation: ${FOLLOW_MODES.join(', ')}. It changes only your own notices.`,
    { table: tableArg, id: idArg, mode: z.enum(FOLLOW_MODES) }, ALTERS,
    ({ table, id, mode }) => api('POST', `/api/conversation/${about(table, id)}/follow`, { mode }))

  tool('share_row',
    'Share one row with one person, who is told: may "view" or "edit", until ends_on if given. The same call changes a share that is there; may "none" takes it back, '
    + 'and the row closes to them at once. You can give no more than you may do yourself. Ask your person before sharing a row with someone new.',
    {
      table: tableArg, id: idArg,
      person: z.string().min(1).describe('The person\'s id, as find_people gives it'),
      may: z.enum(['view', 'edit', 'none']),
      ends_on: z.string().nullable().optional().describe('The last day of the share, YYYY-MM-DD; null for no end'),
    }, ALTERS,
    async ({ table, id, person, may, ends_on }) => {
      const { shares } = (await api('GET', `/api/shares/${about(table, id)}`)) as unknown as { shares: Share[] }
      const held = shares.find((share) => share.person === person)
      if (may === 'none') {
        if (!held) throw new AppError('ValidationError', 'This row is not shared with them')
        await api('DELETE', `/api/shares/${encodeURIComponent(held.id)}`)
        return { shared: false }
      }
      if (held) await api('PATCH', `/api/shares/${encodeURIComponent(held.id)}`, { may, ...(ends_on !== undefined ? { ends_on } : {}) })
      else await api('POST', '/api/shares', { table, row_id: id, person, may, ...(ends_on ? { ends_on } : {}) })
      // A share changed without naming its end keeps the end it had.
      return { shared: true, may, ends_on: ends_on !== undefined ? ends_on : held?.ends_on ?? null }
    })
}
