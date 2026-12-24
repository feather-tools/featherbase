// Repairs (test-apps/repairs) as tests meet it: installed, with the people they name, driven through its own actions and
// reads over HTTP. Anjali reports what is broken, the repairs team (role Repairs Team) gives it to someone, and Bala is given it.
import { randomUUID } from 'node:crypto'
import { expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { REPAIRS } from './made-up-app'

export const TEAM = 'Repairs Team'
export const ADMINISTRATOR = 'Administrator'
export type Repair = { row_id: string; updated_at: string; title: string; reported_by: string; repair_state: string; assigned_to?: string | null }
export type Reply = { status: number; body: any }

/** Writes one of an app's settings, as the Admin does: an ordinary App Setting row. */
export async function setting(admin: TestClient, name: string, value: unknown) {
  const filters = encodeURIComponent(JSON.stringify([['row_id', '=', name]]))
  const current = (await admin.get<any>(`/api/table/App%20Setting?filters=${filters}&fields=${encodeURIComponent('["row_id","updated_at"]')}`)).data[0]
  await admin.post('/api/save_row', { table: 'App Setting', row: { row_id: name, updated_at: current?.updated_at, value: JSON.stringify(value) } })
}

export class Repairs {
  people: Record<string, TestClient> = {}
  ids: Record<string, string> = {}
  repair!: Repair
  last: Reply = { status: 0, body: null }
  private ready = false

  constructor(readonly admin: TestClient, readonly createUser: CreateUserFn) {
    this.people[ADMINISTRATOR] = admin
    this.ids[ADMINISTRATOR] = admin.user!
  }

  /** A person, created once, named by their part. */
  async person(name: string, roles: string[] = []) {
    const client = this.people[name] ??= await this.createUser({ email: `${name.toLowerCase()}@people.example.test`, fullName: name, roles })
    this.ids[name] = client.user!
    return client
  }

  async setup() {
    if (this.ready) return this
    await REPAIRS.install(this.admin)
    for (const name of ['Anjali', 'Colleague', 'Bala']) await this.person(name)
    await this.person('Farida', [TEAM])
    this.ready = true
    return this
  }

  /** One HTTP request as that person: the status and body, refused or not. */
  async call(actor: string, path: string, data?: unknown, method = 'POST'): Promise<Reply> {
    const response = await this.people[actor]!.fetch(path, { method, ...(data === undefined ? {} : { body: JSON.stringify(data) }) })
    const text = await response.text()
    let body: any
    try { body = JSON.parse(text) } catch { body = text }
    return { status: response.status, body }
  }

  /** One of Repairs' actions, on the current repair; unless `attempt`, it must succeed. */
  async action(name: string, payload: Record<string, unknown>, actor: string, { attempt = false, key = randomUUID() as string } = {}) {
    this.last = await this.call(actor, `/api/app_actions/repairs/${name}`, { idempotencyKey: key,
      payload: { ...(name === 'report' ? {} : { row_id: this.repair.row_id, updated_at: this.repair.updated_at }), ...payload } })
    if (!attempt) expect(this.last.status, JSON.stringify(this.last.body)).toBe(200)
    if (this.last.status === 200) this.repair = this.last.body.result.repair
    return this.last
  }
  async read(name: string, payload: object, actor: string) {
    const response = await this.call(actor, `/api/app_reads/repairs/${name}`, { payload })
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    return response.body.result.answer
  }
  open(actor: string) { return this.read('detail', { row_id: this.repair.row_id }, actor) }

  async report(title = 'Freezer alarm', details = 'It rings all night', actor = 'Anjali') {
    await this.setup()
    await this.action('report', { title, details }, actor)
    return this.repair
  }
  assign(to: string | null, actor = 'Farida') { return this.action('assign', { assigned_to: to && this.ids[to] }, actor) }
}
