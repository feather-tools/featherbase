import type { PageStatus } from 'shared'
import { sql } from './db'
import { AppError } from './errors'
import { isPrivileged } from './permissions'

// #1410 (ADR 0032): who may open a page is decided here, not by grants on the
// Page Table. A Published page opens for anyone signed in; a Draft only for
// someone who may build. To anyone else a Draft is exactly a page that is not
// there, so its name tells them nothing, and so is the draft of a page that is
// already published.

export interface PageListing { name: string; title: string; module: string; status: PageStatus; description: string | null }
export interface OpenPage extends PageListing {
  html: string
  updated_at: string
  builds: boolean
  draft: boolean
  has_draft: boolean
  problem?: string | null
}

/** The pages `user` may open, by title; of one module when it is named. */
export async function pagesFor(user: string, module?: string): Promise<PageListing[]> {
  const builds = await isPrivileged(user)
  const rows = await sql`
    select row_id as name, title, module, status, description from page
    where retired_at is null
      ${builds ? sql`` : sql`and status = 'Published'`}
      ${module === undefined ? sql`` : sql`and module = ${module}`}
    order by title asc, row_id asc`
  return rows as unknown as PageListing[]
}

async function pageRow(user: string, name: string) {
  const builds = await isPrivileged(user)
  const [row] = await sql`
    select row_id as name, title, module, status, description, html, draft_html, problem, updated_at from page
    where row_id = ${name} and retired_at is null`
  if (!row || (row.status !== 'Published' && !builds)) throw new AppError('NotFoundError', `There is no page "${name}"`)
  return { row, builds }
}

/** One page, for `user`: the draft for someone who builds, unless they ask for what everyone sees. */
export async function openPage(user: string, name: string, live = false): Promise<OpenPage> {
  const { row, builds } = await pageRow(user, name)
  const draft = builds && row.draft_html != null && !(live && row.html != null)
  const html = (draft ? row.draft_html : row.html) as string
  return {
    name: row.name, title: row.title, module: row.module, status: row.status, description: row.description,
    html, updated_at: (row.updated_at as Date).toISOString(),
    builds, draft, has_draft: builds && row.draft_html != null,
    ...(builds ? { problem: row.problem } : {}),
  } as OpenPage
}

/** Keeps what went wrong when a builder opened the page as it is saved now, for the agent that wrote it to read. Only a
 *  builder's: an agent acts on these words, so nobody else gets to write them. It changes no version. */
export async function keepProblem(user: string, name: string, problem: unknown, updatedAt: unknown): Promise<void> {
  const { row, builds } = await pageRow(user, name)
  if (!builds) throw new AppError('PermissionError', 'Only someone who may build pages can say what is wrong with one')
  if (typeof problem !== 'string' || typeof updatedAt !== 'string') throw new AppError('ValidationError', 'Expected { problem, updated_at }')
  if ((row.updated_at as Date).toISOString() !== updatedAt) return
  await sql`update page set problem = ${problem.slice(0, 1000)} where row_id = ${name} and updated_at = ${row.updated_at} and problem is null`
}
