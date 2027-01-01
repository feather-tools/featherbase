import type { Context } from 'hono'
import { SITE_HEADER, type SiteState } from 'shared'

type ErrorType =
  | 'ValidationError'
  | 'BadRequestError'
  | 'AuthenticationError'
  | 'PermissionError'
  | 'NotFoundError'
  | 'ConflictError'
  | 'SiteUpdatedError'
  | 'SiteUpdatingError'
  | 'NotSetUpError'
  | 'MethodNotAllowedError'
  | 'DataSourceError'
  | 'ServiceUnavailableError'
  | 'RateLimitError'
  | 'InternalError'

const STATUS: Record<ErrorType, number> = {
  ValidationError: 417, // business validation (a rule the row breaks); see #528
  BadRequestError: 400, // malformed request (bad JSON, bad params)
  AuthenticationError: 401,
  PermissionError: 403,
  NotFoundError: 404,
  ConflictError: 409,
  // #1960: the page is from before an update, and the site is switching over
  // to one. Each answer carries SITE_HEADER too, so a page acts on it
  // whichever of its clients asked.
  SiteUpdatedError: 409,
  SiteUpdatingError: 503,
  // #620: an installed app whose required settings or secrets are missing:
  // an instance still to be configured, not an outage.
  NotSetUpError: 409,
  MethodNotAllowedError: 405,
  // EDS-11: an external data source is unreachable/failed — an upstream
  // failure (502), never disguised as an empty result.
  DataSourceError: 502,
  // A service Featherbase depends on to answer this request (the delegated
  // sign-in provider) did not answer usably — "try again later", not a
  // verdict on what the caller sent.
  ServiceUnavailableError: 503,
  // The same type the request-rate limiters answer with: try again later.
  RateLimitError: 429,
  InternalError: 500,
}

const SITE_STATE: Partial<Record<ErrorType, SiteState>> = { SiteUpdatedError: 'updated', SiteUpdatingError: 'updating' }

export class AppError extends Error {
  type: ErrorType
  fields?: Record<string, string>
  /** Of a change to several rows: the row it was refused for, which the message names by its id. */
  row?: string
  constructor(type: ErrorType, message: string, fields?: Record<string, string>) {
    super(message)
    this.type = type
    this.fields = fields
  }
}

/** #1960: refused only because of an update, over or under way: it says nothing of what the person may see. */
export const becauseOfAnUpdate = (err: unknown): boolean => err instanceof AppError && SITE_STATE[err.type] !== undefined

/** Run `work`; a refusal it raises (an AppError, of one of the `accept`ed
 *  types when given) is answered by `refused`. Any other failure, such as a
 *  database fault, is re-thrown unchanged, never mistaken for a refusal. */
export async function orWhenRefused<T, R>(
  work: () => Promise<T>,
  refused: (err: AppError) => R | Promise<R>,
  accept?: readonly ErrorType[],
): Promise<T | R> {
  try {
    return await work()
  } catch (err) {
    if (err instanceof AppError && (!accept || accept.includes(err.type))) return refused(err)
    throw err
  }
}

/** The HTTP status errorResponse answers `err` with — for a log line that names it. */
export function statusOf(err: unknown): number {
  if (err instanceof AppError) return STATUS[err.type]
  if ((err as { code?: string })?.code === '23P01') return 409
  if (err instanceof SyntaxError) return 400
  return 500
}

export function errorResponse(c: Context, err: unknown) {
  if (err instanceof AppError) {
    const site = SITE_STATE[err.type]
    if (site) c.header(SITE_HEADER, site)
    return c.json(
      // ONE envelope, and nothing beside it: `error: { type, message, fields?, row? }`.
      // This body used to carry Frappe's top-level `exc_type` as well (with
      // NotFound spelled DoesNotExistError). That was wire parity for the
      // replication phase and is a CLAUDE.md invariant-4 violation now.
      { error: { type: err.type, message: err.message, ...(err.fields ? { fields: err.fields } : {}), ...(err.row ? { row: err.row } : {}) } },
      STATUS[err.type] as 403,
    )
  }
  // An exclusion constraint (one holder at a time) refusing a write that no
  // path mapped is a conflict, not a server fault.
  if ((err as { code?: string })?.code === '23P01')
    return c.json({ error: { type: 'ConflictError', message: 'That value is already held for an overlapping period' } }, 409)
  // A SyntaxError here means c.req.json() failed on a malformed body — a
  // client error, not a server fault.
  if (err instanceof SyntaxError) {
    return c.json({ error: { type: 'BadRequestError', message: 'Malformed JSON body' } }, 400)
  }
  console.error(err)
  return c.json({ error: { type: 'InternalError', message: 'Internal server error' } }, 500)
}

/** What a caught value says: an Error's message, anything else as text. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
