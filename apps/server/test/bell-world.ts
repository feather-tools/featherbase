// #1669: what the tests of the bell share: a person's list as the platform answers it, read as a sentence, and the
// made-up app Shifts (test-apps/shifts), which tells people things.
import { resolve } from 'node:path'
import { expect } from 'vitest'
import { makeClient, type CreateUserFn, type TestClient } from 'feather-testing-postgres'
import type { Notice, Notices } from 'shared'
import { discoverPackages } from '../src/runtime-packages'
import { drainJobs, loadJobs } from '../src/jobs'
import { makeQueuedJobsDue } from './jobs-due'

export const notices = async (who: TestClient) => (await who.get<Notices>('/api/notices')).notices
export const unread = async (who: TestClient) => (await who.get<{ count: number }>('/api/unread_count')).count

const linkOf = ({ link }: Notice) => !link ? '' : 'record' in link ? `[${link.record.title}]` : link.page.href ? `[${link.page.label}]` : link.page.label
/** A notice as its reader reads it, with [what it links to]: "Asha Rao: Asked you a question on [Racks]". */
export function read(notice: Notice): string {
  const [before, after] = notice.words
  const words = after === undefined ? [before, notice.more, linkOf(notice)].filter(Boolean).join(' | ') : `${before}${linkOf(notice)}${after}`
  return `${notice.from.name}: ${words}${after !== undefined && notice.more ? ` | ${notice.more}` : ''}`
}
export const listed = async (who: TestClient) => (await notices(who)).map(read)

const shifts = (client: TestClient) => makeClient({ request: (path, init) => client.fetch(String(path), {
  ...init, headers: { ...init?.headers, 'X-Featherbase-App-Version': 'shifts@0.0.1' } }) }, client.token, client.user)

/** Shifts installed, with Asha and Ravi working in it, and one swap that Ravi asked for. */
export async function shiftsWorld(admin: TestClient, createUser: CreateUserFn) {
  await loadJobs()
  expect(await discoverPackages([resolve(import.meta.dirname, '../../..', 'test-apps/shifts')])).toEqual([])
  await admin.post('/api/install_app', { name: 'shifts' })
  const worker = async (fullName: string) => shifts(await createUser({ email: `${fullName.split(' ')[0]!.toLowerCase()}-1669@example.test`, fullName, roles: ['Shift Worker'] }))
  const [asha, ravi] = [await worker('Asha Rao'), await worker('Ravi Nair')]
  const swap = (await ravi.post<{ row_id: string }>('/api/save_row', { table: 'shifts.swap', row: { title: 'Friday, 10 am to 12 noon' } })).row_id
  return { asha, ravi, swap }
}
export const approve = (who: TestClient, payload: Record<string, unknown>, idempotencyKey = crypto.randomUUID()) =>
  who.post<{ result: { told: unknown } }>('/api/app_actions/shifts/approve', { idempotencyKey, payload })
export async function runDailyJobs() { await makeQueuedJobsDue(); await drainJobs() }
