import { ADMIN_DUTY, ADMIN_PAGES } from 'shared'
import { SECURITY_TABLES } from './security-tables'

// #1772: the Admin's own jobs. The Admin is an app like the others (ADR 0037), with jobs and no levels. A job is
// one named piece of work: the pages it opens, what its holders may do with which Tables, and the requests those
// pages make. In code a job is a `duty`: jobs.ts is the background jobs.
//
// Two jobs exist. Every other management page and request still asks for a System Manager.

type Reach = 'no' | 'own' | 'all'
export interface AdminDuty {
  key: string
  name: string
  summary: string
  /** Slugs of ADMIN_PAGES: the pages this job opens. */
  pages: string[]
  /** What its holders may do with each Table. Compiled into grants, so every route holds to it. */
  records: Record<string, Partial<Record<'view' | 'add' | 'edit' | 'delete', Reach>>>
  /** For a Table its holders may edit: the only columns they may set. */
  columns: Record<string, string[]>
  /** For a Table its holders may view: the only columns they may read. Every column, when the Table is not named. */
  readable?: Record<string, string[]>
  /** The requests its pages make that no Table grant covers, as `METHOD /path`. Each asks here (assertAdminRequest). */
  routes: string[]
}

export const ADMIN_DUTIES: readonly AdminDuty[] = [
  {
    key: ADMIN_DUTY.linkMotherDuckAccounts,
    name: 'Link MotherDuck Accounts',
    summary: 'Say which person uses each MotherDuck account',
    pages: ['link-motherduck-accounts'],
    // The link is the account's Person and nothing MotherDuck says of it. People themselves stay closed: the page shows
    // the names and identity lines the linking list carries, and finds a person by name as anyone signed in can.
    // #1922: or what the login is, when nobody's. #1919: and why an account came or went, never what changed.
    records: { 'MotherDuck Account': { view: 'all', edit: 'all' }, 'MotherDuck Account Change': { view: 'all', edit: 'all' } },
    // Deciding also clears came_back_on (#1945), which is read-only: nobody sets it by hand.
    columns: { 'MotherDuck Account': ['person', 'outside_kind', 'came_back_on'], 'MotherDuck Account Change': ['reason', 'details', 'asked_by', 'our_team', 'ticket'] },
    routes: ['GET /api/motherduck_accounts/linking', 'GET /api/motherduck_accounts/:id/check', 'POST /api/motherduck_accounts/:id/decide', 'POST /api/motherduck_accounts/sync'],
  },
  {
    key: ADMIN_DUTY.watchHealthAndJobs,
    name: 'Watch Health And Jobs',
    summary: 'See Instance Health and the background jobs, and run a failed job again',
    pages: ['instance-health', 'jobs'],
    records: { 'Background Job': { view: 'all' }, 'Scheduled Job': { view: 'all' } },
    columns: {},
    // Never `payload`: what a job was handed can be a copy of a record from any Table (a webhook's delivery).
    readable: { 'Background Job': ['method', 'job_status', 'attempts', 'max_attempts', 'run_at', 'error', 'repeat_every', 'trigger', 'handed_back_at', 'heartbeat_at', 'due_at'] },
    routes: ['GET /api/instance-health', 'POST /api/retry_job'],
  },
]

// What is never a job: whoever held one of these could give themselves everything else. Making System Managers,
// roles and permissions, installing, updating or removing apps, settings and secrets, sign-in methods, service
// accounts and access tokens.
export const NEVER_GIVEN_TABLES: ReadonlySet<string> = new Set([
  ...SECURITY_TABLES,
  'Person', 'Service Account', 'Access Token', 'System Settings', 'Email Account', 'Data Source', 'Webhook',
  'Client Script', 'Custom Field', 'Metadata Override', 'Table',
])
const NEVER_GIVEN_PAGES: ReadonlySet<string> = new Set(['apps', 'access', 'access-tokens', 'waiting-for-access', 'setup', 'setup/person', 'new-table', 'permissions', 'settings'])
/** The requests a job may answer. Any other management request stays a System Manager's until a job is built for it. */
const GIVABLE_ROUTES: ReadonlySet<string> = new Set([
  'GET /api/motherduck_accounts/linking', 'GET /api/motherduck_accounts/:id/check', 'POST /api/motherduck_accounts/:id/decide',
  'POST /api/motherduck_accounts/sync', 'GET /api/instance-health', 'POST /api/retry_job',
])

/** Refuse, in words, a job that names what is never given. Run when the server loads, and by its test. */
export function checkAdminDuties(duties: readonly AdminDuty[]): void {
  const keys = new Set<string>()
  for (const duty of duties) {
    if (keys.has(duty.key)) throw new Error(`The job ${duty.name} is declared twice`)
    keys.add(duty.key)
    for (const table of new Set([...Object.keys(duty.records), ...Object.keys(duty.columns), ...Object.keys(duty.readable ?? {})]))
      if (NEVER_GIVEN_TABLES.has(table))
        throw new Error(`The job ${duty.name} names the Table ${table}, which is never given by a job: it decides who can do what`)
    for (const page of duty.pages) {
      if (NEVER_GIVEN_PAGES.has(page)) throw new Error(`The job ${duty.name} names the page ${page}, which is never given by a job: it stays with System Managers`)
      if (!ADMIN_PAGES.some((known) => known.slug === page)) throw new Error(`The job ${duty.name} names the page ${page}, which is not a page of the Admin`)
    }
    for (const route of duty.routes)
      if (!GIVABLE_ROUTES.has(route))
        throw new Error(`The job ${duty.name} names the request ${route}, which is never given by a job: only the requests a job is built for are`)
    for (const [table, record] of Object.entries(duty.records))
      for (const verb of ['edit', 'delete'] as const)
        if (record[verb] === 'all' && record.view !== 'all') throw new Error(`The job ${duty.name} may ${verb} every record of ${table} but not view them`)
    for (const table of Object.keys(duty.columns))
      if (!duty.records[table]?.edit) throw new Error(`The job ${duty.name} names columns of ${table}, which it may not edit`)
  }
}
checkAdminDuties(ADMIN_DUTIES)

/** The job that answers this request, if one does. */
export function adminDutyForRequest(route: string): AdminDuty | undefined {
  return ADMIN_DUTIES.find((duty) => duty.routes.includes(route))
}
