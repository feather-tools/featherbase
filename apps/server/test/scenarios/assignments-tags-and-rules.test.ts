// #1658: who a row is assigned to is read by everyone who can open the row, and by no one else.
import { describe, expect, vi } from 'vitest'
import { sql } from '../../src/db'
import { clearControllers, registerController, type HookContext } from '../../src/controllers'
import { expectApiError, grantRole, makePerson } from '../fixtures'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import type { TestClient } from 'feather-testing-postgres'

const scenario = scenarioFor(test, 'assignments-tags-and-rules')
const TASK = 'Asn Task'
const READER = 'Asn Task Reader'
const path = (row: string, table = TASK) => `/api/assignments/${encodeURIComponent(table)}/${row}`

/** A Task assigned to Priya, whose Person row has an address and a phone; READER may read Tasks and nothing else. */
async function assignedTask(admin: TestClient) {
  await admin.post('/api/table_def', { name: TASK, columns: [{ column_name: 'title', column_type: 'Data' }] })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: READER } })
  await grantRole(admin, { table: TASK, role: READER, can_read: true })
  const { row_id: row } = await admin.post<{ row_id: string }>('/api/save_row', { table: TASK, row: { title: 'Count the stock' } })
  const priya = await makePerson({ full_name: 'Priya Asn', email: 'priya-asn@example.com' })
  await admin.post('/api/assign', { table: TASK, row_id: row, assign_to: priya, description: 'private words' })
  return { row, priya }
}

describe('who a row is assigned to (#1658)', () => {
  scenario('A reader sees who the row is assigned to', async ({ admin, createUser }, step) => {
    let task!: Awaited<ReturnType<typeof assignedTask>>, user!: TestClient, answer: unknown
    await step('a Task assigned to Priya', async () => { task = await assignedTask(admin) })
    await step('a user who can open the Task but may not look people up or see to-do lists', async () => {
      user = await createUser({ roles: [READER] })
      await expectApiError(user.get('/api/table/Person'), { status: 403, type: 'PermissionError' })
      await expectApiError(user.get('/api/table/ToDo'), { status: 403, type: 'PermissionError' })
    })
    await step('the user asks who the Task is assigned to', async () => { answer = await user.get(path(task.row)) })
    await step("the answer is Priya's name and nothing else about Priya", () => {
      expect(answer).toEqual({ assignees: [{ id: task.priya, name: 'Priya Asn', can_open: false }] })
    })
  })

  scenario("Someone who can't open the row learns nothing", async ({ admin, createUser }, step) => {
    let task!: Awaited<ReturnType<typeof assignedTask>>, user!: TestClient, asked!: Promise<unknown>
    await step('a Task assigned to Priya', async () => { task = await assignedTask(admin) })
    await step("a user who can't open the Task", async () => { user = await createUser({ roles: [] }) })
    await step('the user asks who the Task is assigned to', () => { asked = user.get(path(task.row)); asked.catch(() => {}) })
    await step('the user is refused', () => expectApiError(asked, { status: 403, type: 'PermissionError' }))
  })

  test('reading a Table does not open the rows a Data Scope leaves out', async ({ admin, createUser }) => {
    const task = await assignedTask(admin)
    const other = (await admin.post<{ row_id: string }>('/api/save_row', { table: TASK, row: { title: 'Another' } })).row_id
    const user = await createUser({ roles: [READER] })
    await admin.post('/api/save_row', { table: 'Data Scope', row: { person: user.user, allow_table: TASK, for_value: other } })
    expect(await user.get(path(other))).toEqual({ assignees: [] })
    await expect(user.get(path(task.row))).rejects.toThrow()
  })

  test('a finished to-do is no longer an assignment', async ({ admin }) => {
    const task = await assignedTask(admin)
    await sql`update todo set todo_status = 'Closed' where reference_name = ${task.row}`
    expect(await admin.get(path(task.row))).toEqual({ assignees: [] })
  })

  test('a retired to-do is no longer an assignment', async ({ admin }) => {
    const task = await assignedTask(admin)
    const [todo] = await sql`select row_id from todo where reference_name = ${task.row}`
    await admin.post(`/api/table/ToDo/${todo!.row_id}:retire`, { reason: 'Assigned by mistake' })
    expect(await admin.get(path(task.row))).toEqual({ assignees: [] })
  })

  test('someone who may open the person is told so; a person with no name is "Unnamed person"', async ({ admin }) => {
    const task = await assignedTask(admin)
    const unnamed = await makePerson({ full_name: null, username: null, email: 'unnamed-asn@example.com' })
    await admin.post('/api/assign', { table: TASK, row_id: task.row, assign_to: unnamed })
    expect((await admin.get<{ assignees: unknown[] }>(path(task.row))).assignees).toEqual(expect.arrayContaining([
      { id: task.priya, name: 'Priya Asn', label: { email: 'priya-asn@example.com' }, can_open: true }, { id: unnamed, name: 'Unnamed person', label: { email: 'unnamed-asn@example.com' }, can_open: true }]))
  })

  // The rule for assigning is as before this read: create on ToDo, and the row must open.
  test('seeing who a row is assigned to does not let a person assign it', async ({ admin, createUser }) => {
    const task = await assignedTask(admin)
    const user = await createUser({ roles: [READER] })
    expect(await user.get(`/api/table/${encodeURIComponent(TASK)}/${task.row}:capabilities`)).toMatchObject({ assign: false })
    await expectApiError(user.post('/api/assign', { table: TASK, row_id: task.row, assign_to: task.priya }), { status: 403, type: 'PermissionError' })
  })

  test('to assign by address a person needs create on ToDo and read on Person, and nothing more', async ({ admin, createUser }) => {
    const task = await assignedTask(admin)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Asn Assigner' } })
    await grantRole(admin, { table: 'ToDo', role: 'Asn Assigner', can_create: true })
    await grantRole(admin, { table: 'Person', role: 'Asn Assigner', can_read: true })
    const user = await createUser({ roles: [READER, 'Asn Assigner'] })
    await makePerson({ full_name: 'Alex Asn', email: 'alex-asn@example.com' })
    await user.post('/api/assign', { table: TASK, row_id: task.row, assign_to: 'alex-asn@example.com' })
    expect((await user.get<{ assignees: { name: string }[] }>(path(task.row))).assignees.map((a) => a.name)).toEqual(['Priya Asn', 'Alex Asn'])
  })
})

describe('the tags in use (#1656)', () => {
  scenario('Another spelling is the same tag', async ({ admin }, step) => {
    let second = ''
    const task = async (tag: string) => {
      const { row_id } = await admin.post<{ row_id: string }>('/api/save_row', { table: TASK, row: { title: tag } })
      await admin.post('/api/tags', { table: TASK, row_id, tag })
      return row_id
    }
    await step('a Task tagged "Follow up"', async () => {
      await admin.post('/api/table_def', { name: TASK, columns: [{ column_name: 'title', column_type: 'Data' }] })
      await task('Follow up')
    })
    await step('the user tags another Task "follow-up"', async () => { second = await task('follow-up') })
    await step('that Task shows the tag "Follow up"', async () => {
      expect(await admin.get(`/api/tags/${encodeURIComponent(TASK)}/${second}`)).toEqual({ tags: ['Follow up'] })
    })
    await step('the Tasks use one tag, "Follow up", on two Tasks', async () => {
      expect(await admin.get(`/api/tags/${encodeURIComponent(TASK)}`)).toEqual({ tags: [{ row_id: expect.any(String), tag: 'Follow up', count: 2 }] })
    })
  })
  scenario('Tags are switched off for a Table', async ({ admin }, step) => {
    let row_id = '', asked!: Promise<unknown>
    await step('a Task tagged "Follow up"', async () => {
      await admin.post('/api/table_def', { name: TASK, columns: [{ column_name: 'title', column_type: 'Data' }] })
      row_id = (await admin.post<{ row_id: string }>('/api/save_row', { table: TASK, row: { title: 'Count the stock' } })).row_id
      await admin.post('/api/tags', { table: TASK, row_id, tag: 'Follow up' })
    })
    await step('an administrator has switched tags off for Tasks', () =>
      admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: TASK, property: 'enable_tags', value: 'false' } }))
    await step('the user tags the Task "Urgent"', () => { asked = admin.post('/api/tags', { table: TASK, row_id, tag: 'Urgent' }); asked.catch(() => {}) })
    await step('it is refused, saying the Table takes no tags', () =>
      expectApiError(asked, { status: 417, message: expect.stringContaining('takes no tags') }))
    await step('the Task still shows only "Follow up"', async () => {
      expect(await admin.get(`/api/tags/${encodeURIComponent(TASK)}/${row_id}`)).toEqual({ tags: ['Follow up'] })
    })
  })
  scenario('A person is offered only the tags of rows they may read', async ({ admin, createUser }, step) => {
    let user!: TestClient, offered: unknown
    const task = async (as: TestClient, tag: string) => {
      const { row_id } = await as.post<{ row_id: string }>('/api/save_row', { table: TASK, row: { title: tag } })
      await as.post('/api/tags', { table: TASK, row_id, tag })
    }
    await step('a user who may read only the Tasks they made', async () => {
      await admin.post('/api/table_def', { name: TASK, columns: [{ column_name: 'title', column_type: 'Data' }] })
      await admin.post('/api/save_row', { table: 'Role', row: { row_id: READER } })
      await grantRole(admin, { table: TASK, role: READER, can_read: true, can_create: true, own_rows_only: true })
      user = await createUser({ roles: [READER] })
    })
    await step('their own Task tagged "Email" and someone else\'s tagged "Resignation"', async () => {
      await task(user, 'Email')
      await task(admin, 'Resignation')
    })
    await step('the user asks which tags the Tasks use', async () => { offered = await user.get(`/api/tags/${encodeURIComponent(TASK)}`) })
    await step('they are given "Email", on one Task, and nothing of "Resignation"', () => {
      expect(offered).toEqual({ tags: [{ row_id: expect.any(String), tag: 'Email', count: 1 }] })
    })
  })
  scenario('A tag is renamed once', async ({ admin }, step) => {
    const VISIT = 'Asn Visit'
    const tags = (table: string, row: string) => admin.get(`/api/tags/${encodeURIComponent(table)}/${row}`)
    await step('two Tasks and a Visit tagged "urgent"', async () => {
      for (const [table, rows] of [[TASK, ['T-1', 'T-2']], [VISIT, ['V-1']]] as const) {
        await admin.post('/api/table_def', { name: table, id_pattern: 'prompt', columns: [{ column_name: 'title', column_type: 'Data' }] })
        for (const row_id of rows) {
          await admin.post('/api/save_row', { table, row: { row_id, title: 'x' } })
          await admin.post('/api/tags', { table, row_id, tag: 'urgent' })
        }
      }
    })
    await step('an administrator renames the Tasks\' tag to "very urgent"', async () => {
      const { data } = await admin.get<{ data: { row_id: string; updated_at: string }[] }>(
        `/api/table/Tag?filters=${encodeURIComponent(JSON.stringify([['ref_table', '=', TASK]]))}&fields=${encodeURIComponent('["row_id","updated_at"]')}`)
      expect(data).toHaveLength(1)
      await admin.post('/api/save_row', { table: 'Tag', row: { ...data[0]!, tag: 'very urgent' } })
    })
    await step('both Tasks show "very urgent"', async () => {
      for (const row of ['T-1', 'T-2']) expect(await tags(TASK, row)).toEqual({ tags: ['very urgent'] })
    })
    await step('the Visit still shows "urgent"', async () => { expect(await tags(VISIT, 'V-1')).toEqual({ tags: ['urgent'] }) })
  })
  scenario('The old word is the renamed tag', async ({ admin }, step) => {
    const at = `/api/tags/${encodeURIComponent(TASK)}`
    const task = async (row_id: string, tag: string) => {
      await admin.post('/api/save_row', { table: TASK, row: { row_id, title: 'x' } })
      await admin.post('/api/tags', { table: TASK, row_id, tag })
    }
    await step('a Task tagged "urgent", and the tag renamed to "very urgent"', async () => {
      await admin.post('/api/table_def', { name: TASK, id_pattern: 'prompt', columns: [{ column_name: 'title', column_type: 'Data' }] })
      await task('T-1', 'urgent')
      const { data } = await admin.get<{ data: { row_id: string; updated_at: string }[] }>(
        `/api/table/Tag?filters=${encodeURIComponent(JSON.stringify([['ref_table', '=', TASK]]))}&fields=${encodeURIComponent('["row_id","updated_at"]')}`)
      await admin.post('/api/save_row', { table: 'Tag', row: { ...data[0]!, tag: 'very urgent' } })
    })
    await step('the user tags another Task "Urgent"', () => task('T-2', 'Urgent'))
    await step('that Task shows the tag "very urgent"', async () => { expect(await admin.get(`${at}/T-2`)).toEqual({ tags: ['very urgent'] }) })
    await step('the Tasks use one tag, "very urgent", on two Tasks', async () => {
      expect(await admin.get(at)).toMatchObject({ tags: [{ tag: 'very urgent', count: 2 }] })
    })
  })
  scenario('Someone else sees who took a tag off', async ({ admin, createUser }, step) => {
    let priya!: TestClient, user!: TestClient, row_id = ''
    await step('a Task that Priya tagged "urgent"', async () => {
      await admin.post('/api/table_def', { name: TASK, columns: [{ column_name: 'title', column_type: 'Data' }] })
      await admin.post('/api/save_row', { table: 'Role', row: { row_id: READER } })
      await grantRole(admin, { table: TASK, role: READER, can_read: true })
      row_id = (await admin.post<{ row_id: string }>('/api/save_row', { table: TASK, row: { title: 'Count the stock' } })).row_id
      priya = await createUser({ fullName: 'Priya Asn', roles: [READER] })
      await priya.post('/api/tags', { table: TASK, row_id, tag: 'urgent' })
    })
    await step('a user who may only read Tasks', async () => { user = await createUser({ roles: [READER] }) })
    await step('Priya takes "urgent" off the Task', () => priya.delete(`/api/tags/${encodeURIComponent(TASK)}/${row_id}/urgent`))
    await step('the Task\'s history tells the user that Priya added "urgent" and later removed it', async () => {
      const { versions } = await user.get<{ versions: { author_name: string; data: { tag?: unknown } }[] }>(`/api/activity/${encodeURIComponent(TASK)}/${row_id}`)
      expect(versions.map((v) => [v.author_name, v.data.tag])).toEqual([
        ['Priya Asn', { action: 'added', tag: 'urgent' }], ['Priya Asn', { action: 'removed', tag: 'urgent' }]])
    })
  })
})

describe('finding rows by tag (#1867)', () => {
  type Listed = { data: { row_id: string }[]; total: number }
  const list = (as: TestClient, ...tags: string[]) => as.get<Listed>(
    `/api/table/${encodeURIComponent(TASK)}?filters=${encodeURIComponent(JSON.stringify([['row_id', 'tagged', tags]]))}`)
  const task = async (as: TestClient, ...tags: string[]) => {
    const { row_id } = await as.post<{ row_id: string }>('/api/save_row', { table: TASK, row: { title: tags.join() } })
    for (const tag of tags) await as.post('/api/tags', { table: TASK, row_id, tag })
    return row_id
  }
  scenario('Two tags keep the rows that carry either', async ({ admin }, step) => {
    const made: string[] = []
    let listed!: Listed
    await step('a Task tagged "Urgent", one tagged "Customer visit" and one tagged "Later"', async () => {
      await admin.post('/api/table_def', { name: TASK, columns: [{ column_name: 'title', column_type: 'Data' }] })
      for (const tag of ['Urgent', 'Customer visit', 'Later']) made.push(await task(admin, tag))
    })
    await step('the user lists the Tasks tagged "urgent" or "customer-visit"', async () => { listed = await list(admin, 'urgent', 'customer-visit') })
    await step('the first two are listed, and the third is not', () => {
      expect(listed.data.map((r) => r.row_id).sort()).toEqual(made.slice(0, 2).sort())
      expect(listed.total).toBe(2)
    })
  })
  scenario('A kept filter finds a renamed tag, and says its word only to who may see it', async ({ admin, createUser }, step) => {
    type Named = Listed & { tag_words?: Record<string, string> }
    let user!: TestClient, mine!: Named, theirs!: Named
    const open = (as: TestClient) => as.get<Named>(`/api/table/${encodeURIComponent(TASK)}?with_tags=true&filters=${encodeURIComponent('[["row_id","tagged",["urgent"]]]')}`)
    await step('a user who may read only the Tasks they made', async () => {
      await admin.post('/api/table_def', { name: TASK, columns: [{ column_name: 'title', column_type: 'Data' }] })
      await admin.post('/api/save_row', { table: 'Role', row: { row_id: READER } })
      await grantRole(admin, { table: TASK, role: READER, can_read: true, can_create: true, own_rows_only: true })
      user = await createUser({ roles: [READER] })
    })
    await step('someone else\'s Task tagged "urgent", since renamed to "closing the shop"', async () => {
      await task(admin, 'urgent')
      const { data: [tag] } = await admin.get<{ data: { row_id: string; updated_at: string }[] }>(`/api/table/Tag?fields=${encodeURIComponent('["row_id","updated_at"]')}&filters=${encodeURIComponent(JSON.stringify([['ref_table', '=', TASK]]))}`)
      await admin.post('/api/save_row', { table: 'Tag', row: { ...tag, tag: 'closing the shop' } })
    })
    await step('both open the list of Tasks they had narrowed to "urgent"', async () => { mine = await open(user); theirs = await open(admin) })
    await step('the other person finds the Task, and is told the tag is now "closing the shop"', () =>
      expect(theirs).toMatchObject({ total: 1, tag_words: { urgent: 'closing the shop' } }))
    await step('the user finds nothing and is told nothing', () => {
      expect(mine.total).toBe(0)
      expect(mine).not.toHaveProperty('tag_words')
    })
  })
  scenario('A list tells nothing of a tag on a row the person may not read', async ({ admin, createUser }, step) => {
    let user!: TestClient, own = '', listed!: Listed
    await step('a user who may read only the Tasks they made', async () => {
      await admin.post('/api/table_def', { name: TASK, columns: [{ column_name: 'title', column_type: 'Data' }] })
      await admin.post('/api/save_row', { table: 'Role', row: { row_id: READER } })
      await grantRole(admin, { table: TASK, role: READER, can_read: true, can_create: true, own_rows_only: true })
      user = await createUser({ roles: [READER] })
    })
    await step('their own Task and someone else\'s, both tagged "Follow up", and someone else\'s also tagged "Resignation"', async () => {
      own = await task(user, 'Follow up')
      await task(admin, 'Follow up', 'Resignation')
    })
    await step('the user lists the Tasks tagged "Follow up"', async () => { listed = await list(user, 'Follow up') })
    await step('only their own Task is listed, and the tags in Quick Filter are "Follow up", on one Task', async () => {
      expect(listed).toMatchObject({ data: [{ row_id: own }], total: 1 })
      const counted = await user.get(`/api/table/${encodeURIComponent(TASK)}:narrow?lists=${encodeURIComponent('[{"path":[{"tags":true}]}]')}`)
      expect(counted).toEqual({ lists: [{ values: [{ value: 'Follow up', count: 1 }] }] })
    })
    await step('the Tasks tagged "Resignation" are none, the same as for a tag that no Task carries', async () => {
      expect(await list(user, 'Resignation')).toEqual(await list(user, 'Nobody uses this'))
      expect((await list(admin, 'Resignation')).total).toBe(1)
    })
  })
})

describe('the person a rule records is written as a save (#1984)', () => {
  const TICKET = 'Asn Rule Ticket'
  /** A rule that assigns every new ticket to Priya and records her in the ticket's agent field. */
  async function ruleForPriya(admin: TestClient): Promise<string> {
    await admin.post('/api/table_def', { name: TICKET, columns: [{ column_name: 'title', column_type: 'Data' }, { column_name: 'agent', column_type: 'Reference', reference_table: 'Person' }] })
    const priya = await makePerson({ full_name: 'Priya Asn', email: 'priya-asn@example.com' })
    await admin.post('/api/save_row', { table: 'Assignment Rule', row: { row_id: 'Asn Rule Priya', ref_table: TICKET, assign_to_field: 'agent', users: [{ user: priya }] } })
    return priya
  }
  const newTicket = (admin: TestClient) => admin.post<{ row_id: string; updated_at: string; agent: string | null }>('/api/save_row', { table: TICKET, row: { title: 'Printer is down' } })
  const stored = async (row: string) => (await sql`select agent, updated_at, updated_by from featherbase.asn_rule_ticket where row_id = ${row}`)[0]!

  scenario('A script refuses the person the rule picked', async ({ admin }, step) => {
    let priya = '', ticket = ''
    await step('a rule that assigns new tickets to Priya and records her in the ticket\'s agent field', async () => { priya = await ruleForPriya(admin) })
    await step('a script on tickets that refuses a ticket whose agent is Priya', () => admin.post('/api/save_row', {
      table: 'Server Script',
      row: { row_id: 'asn-not-priya', script_type: 'Document Event', ref_table: TICKET, event: 'validate', enabled: true, script: `if (doc.agent === ${JSON.stringify(priya)}) featherbase.throw("Priya takes no tickets")` },
    }))
    await step('a new ticket is created', async () => { ticket = (await newTicket(admin)).row_id })
    await step('the ticket\'s agent field is empty', async () => { expect((await stored(ticket)).agent).toBeNull() })
    await step('the ticket is assigned to Priya', async () => {
      expect(await admin.get(path(ticket, TICKET))).toMatchObject({ assignees: [{ id: priya }] })
    })
  })

  test('an app\'s hooks see the person recorded, and the ticket answered to its maker can still be saved', async ({ admin }) => {
    const priya = await ruleForPriya(admin)
    const seen: string[] = []
    const note = (event: string) => ({ row, old, isNew }: HookContext) => { if (!isNew) seen.push(`${event}: ${String(old?.agent)} -> ${String(row.agent)}`) }
    registerController({ table: TICKET, hooks: { before_validate: note('before_validate'), validate: note('validate'), before_save: note('before_save'), after_save: note('after_save'), on_update: note('on_update') } })
    let made!: Awaited<ReturnType<typeof newTicket>>
    try {
      made = await newTicket(admin)
    } finally { clearControllers(TICKET) }
    expect(seen).toEqual(['before_validate', 'validate', 'before_save', 'after_save', 'on_update'].map((event) => `${event}: null -> ${priya}`))
    expect(made.agent).toBe(priya)
    expect((await stored(made.row_id)).agent).toBe(priya)
    // The stamp is not the maker's change: the row keeps the time it was answered with, so their next save goes through.
    await admin.post('/api/save_row', { table: TICKET, row: { row_id: made.row_id, updated_at: made.updated_at, title: 'Printer is down again' } })
  })

  test('the stamp leaves the time and the last editor of the row as they were', async ({ admin, createUser }) => {
    const priya = await ruleForPriya(admin)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Asn Ticket Maker' } })
    await grantRole(admin, { table: TICKET, role: 'Asn Ticket Maker', can_read: true, can_create: true, can_write: true })
    const maker = await createUser({ roles: ['Asn Ticket Maker'] })
    const made = await newTicket(maker)
    const row = await stored(made.row_id)
    expect(row.agent).toBe(priya)
    expect(row.updated_by).toBe(maker.user)
    expect(new Date(row.updated_at as string).toISOString()).toBe(new Date(made.updated_at).toISOString())
  })

  test('a hook that breaks on the stamp leaves the field empty, and the new ticket is answered and its webhook sent', async ({ admin }) => {
    await ruleForPriya(admin)
    await admin.post('/api/save_row', { table: 'Webhook', row: { webhook_table: TICKET, webhook_event: 'after_insert', request_url: 'http://127.0.0.1:9/hook', webhook_secret: 's', enabled: true } })
    const queued = async () => (await sql`select 1 from background_job where method = 'deliver_webhook'`).length
    const before = await queued()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    registerController({ table: TICKET, hooks: { before_save: ({ isNew }) => { if (!isNew) throw new Error('the hook broke') } } })
    let made!: Awaited<ReturnType<typeof newTicket>>
    try {
      made = await newTicket(admin)
      expect(warn.mock.calls.flat().join(' ')).toContain('the hook broke')
    } finally { clearControllers(TICKET); warn.mockRestore() }
    expect(made.row_id).toBeTruthy()
    expect((await stored(made.row_id)).agent).toBeNull()
    expect(await queued()).toBe(before + 1)
  })

  test('a hook that changes another column on the stamp is told in the log that its change is not stored', async ({ admin }) => {
    await ruleForPriya(admin)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    registerController({ table: TICKET, hooks: { before_save: ({ row, isNew }) => { if (!isNew) row.title = 'Rewritten' } } })
    let made!: Awaited<ReturnType<typeof newTicket>>
    try {
      made = await newTicket(admin)
      expect(warn.mock.calls.flat().join(' ')).toMatch(new RegExp(`${TICKET}.*title.*not stored`))
    } finally { clearControllers(TICKET); warn.mockRestore() }
    expect((await sql`select title from featherbase.asn_rule_ticket where row_id = ${made.row_id}`)[0]!.title).toBe('Printer is down')
  })
})
