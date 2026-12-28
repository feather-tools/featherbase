// #1658: who a row is assigned to is read by everyone who can open the row, and by no one else.
import { describe, expect } from 'vitest'
import { sql } from '../../src/db'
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
    `/api/table/${encodeURIComponent(TASK)}?filters=${encodeURIComponent(JSON.stringify(tags.map((t) => ['row_id', 'tagged', t])))}`)
  const task = async (as: TestClient, ...tags: string[]) => {
    const { row_id } = await as.post<{ row_id: string }>('/api/save_row', { table: TASK, row: { title: tags.join() } })
    for (const tag of tags) await as.post('/api/tags', { table: TASK, row_id, tag })
    return row_id
  }
  scenario('Two tags keep the rows that carry both', async ({ admin }, step) => {
    let both = '', listed!: Listed
    await step('a Task tagged "Urgent" and "Customer visit", one tagged "Urgent" and one tagged "Customer visit"', async () => {
      await admin.post('/api/table_def', { name: TASK, columns: [{ column_name: 'title', column_type: 'Data' }] })
      both = await task(admin, 'Urgent', 'Customer visit')
      await task(admin, 'Urgent')
      await task(admin, 'Customer visit')
    })
    await step('the user lists the Tasks tagged "urgent" and "customer-visit"', async () => { listed = await list(admin, 'urgent', 'customer-visit') })
    await step('only the Task carrying both is listed', () => expect(listed).toMatchObject({ data: [{ row_id: both }], total: 1 }))
  })
  scenario('A kept filter finds a renamed tag, and says its word only to who may see it', async ({ admin, createUser }, step) => {
    type Named = Listed & { tag_words?: Record<string, string> }
    let user!: TestClient, mine!: Named, theirs!: Named
    const open = (as: TestClient) => as.get<Named>(`/api/table/${encodeURIComponent(TASK)}?with_tags=true&filters=${encodeURIComponent('[["row_id","tagged","urgent"]]')}`)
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
  scenario('A list has a Tags button only where the person may see a tag', async ({ admin, createUser }, step) => {
    let user!: TestClient, own = ''
    const open = () => user.get<{ tagged: boolean }>(`/api/table/${encodeURIComponent(TASK)}?with_tags=true`)
    let list!: { tagged: boolean }
    await step('a user who may read only the Tasks they made', async () => {
      await admin.post('/api/table_def', { name: TASK, columns: [{ column_name: 'title', column_type: 'Data' }] })
      await admin.post('/api/save_row', { table: 'Role', row: { row_id: READER } })
      await grantRole(admin, { table: TASK, role: READER, can_read: true, can_create: true, own_rows_only: true })
      user = await createUser({ roles: [READER] })
    })
    await step('their own Task, and someone else\'s tagged "Resignation"', async () => {
      own = await task(user)
      await task(admin, 'Resignation')
    })
    await step('the user opens the list of Tasks', async () => { list = await open() })
    await step('it is told there are no tags', () => expect(list.tagged).toBe(false))
    await step('the user tags their own Task "Follow up"', () => user.post('/api/tags', { table: TASK, row_id: own, tag: 'Follow up' }))
    await step('the list is told there are tags', async () => expect((await open()).tagged).toBe(true))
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
    await step('only their own Task is listed, and the tags offered are "Follow up", on one Task', async () => {
      expect(listed).toMatchObject({ data: [{ row_id: own }], total: 1 })
      const offered = await user.get(`/api/tags/${encodeURIComponent(TASK)}?filters=${encodeURIComponent('[["row_id","tagged","Follow up"]]')}`)
      expect(offered).toEqual({ tags: [{ row_id: expect.any(String), tag: 'Follow up', count: 1 }] })
    })
    await step('the Tasks tagged "Resignation" are none, the same as for a tag that no Task carries', async () => {
      expect(await list(user, 'Resignation')).toEqual(await list(user, 'Nobody uses this'))
      expect((await list(admin, 'Resignation')).total).toBe(1)
    })
  })
})
