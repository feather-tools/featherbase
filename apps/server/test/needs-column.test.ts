// A column that needs another column filled first (openspec change
// needs-column). The spec's scenarios are in scenarios/needs-column.test.ts;
// these are the checks and paths around them. Made-up data only.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect } from 'vitest'
import { test, patchDoc } from './pg-test'
import { expectApiError, grantRole, makePerson, makeTable } from './fixtures'
import { validate } from '../src/validate'
import { operationSchema, replayForward } from '../src/runtime-migrations'

type Row = Record<string, unknown> & { row_id: string; updated_at: string }
const PROJECT = 'Nd Project'
const TASK = 'Nd Task'
const title = { column_name: 'title', column_type: 'Data' }
const project = { column_name: 'project', label: 'Project', column_type: 'Reference', reference_table: PROJECT }
const assignee = { column_name: 'assignee', label: 'Assignee', column_type: 'Reference', reference_table: 'Person', needs_column: 'project' }

describe('a needed column is checked where it is declared', () => {
  test('a column cannot need itself, or a column that needs it', async ({ admin }) => {
    await expectApiError(admin.post('/api/table_def', { name: TASK, columns: [title, { ...assignee, needs_column: 'assignee' }] }),
      { status: 417, fields: { assignee: 'Assignee cannot need itself' } })
    // Two columns that need each other could never be filled.
    await expectApiError(admin.post('/api/table_def', { name: TASK, columns: [
      { ...title, needs_column: 'note' },
      { column_name: 'note', label: 'Note', column_type: 'Data', needs_column: 'title' },
    ] }), { status: 417, fields: { title: 'Title needs itself, through Note' } })
  })

  test('a required column cannot need another column', async ({ admin }) => {
    await makeTable(admin, { name: PROJECT, columns: ['project_name'] })
    await expectApiError(admin.post('/api/table_def', { name: TASK, columns: [title, project, { ...assignee, reqd: true }] }),
      { status: 417, fields: { assignee: 'A required column cannot need another column' } })
  })

  test('featherbase validate refuses an app column that needs a missing column', async () => {
    const fixture = join(dirname(fileURLToPath(import.meta.url)), '../../../test-apps/fixtures/validate')
    const root = mkdtempSync(join(tmpdir(), 'featherbase-needs-'))
    try {
      cpSync(fixture, root, { recursive: true })
      const file = join(root, 'apps/shelf/featherbase.json')
      const manifest = JSON.parse(readFileSync(file, 'utf8'))
      manifest.tables[0].columns.find((c: { column_name: string }) => c.column_name === 'counted_by').needs_column = 'team'
      writeFileSync(file, JSON.stringify(manifest, null, 2))
      const report = await validate({ paths: [root] })
      expect(report.errors.map((e) => e.message).join('\n')).toContain('shelf.item: Counted by needs team, which is not a column of this Table')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("an app's alterColumn step can set and remove it", () => {
    const step = (to: unknown, from: unknown) => operationSchema.safeParse({ kind: 'alterColumn', table: 'todo.task', column: 'assigned_to', from, to })
    expect(step({ needs_column: 'project' }, { needs_column: null }).success).toBe(true)
    expect(step({ needs_column: null }, { needs_column: 'project' }).success).toBe(true)
  })

  test('the Table keeps it, and the meta shows it', async ({ admin }) => {
    await makeTable(admin, { name: PROJECT, columns: ['project_name'] })
    await makeTable(admin, { name: TASK, columns: [title, project, assignee] })
    const meta = await admin.get<{ columns: { column_name: string; needs_column?: string | null }[] }>(`/api/table/${encodeURIComponent(TASK)}:meta`)
    expect(meta.columns.find((c) => c.column_name === 'assignee')?.needs_column).toBe('project')
    expect(meta.columns.find((c) => c.column_name === 'project')?.needs_column ?? null).toBeNull()
    // A column editor sends the column back with it emptied.
    await admin.put(`/api/table_def/${encodeURIComponent(TASK)}`, { columns: [title, project, { ...assignee, needs_column: null }] })
    const after = await admin.get<typeof meta>(`/api/table/${encodeURIComponent(TASK)}:meta`)
    expect(after.columns.find((c) => c.column_name === 'assignee')?.needs_column ?? null).toBeNull()
  })
})

describe('a save with a needed column', () => {
  async function tasks(admin: Parameters<typeof makeTable>[0]) {
    await makeTable(admin, { name: PROJECT, title_column: 'project_name', columns: ['project_name'] })
    await admin.post(`/api/table/${encodeURIComponent(PROJECT)}`, { row_id: 'garden', project_name: 'Garden' })
    return makeTable(admin, { name: TASK, columns: [title, project, assignee] })
  }

  test('a value is kept while the needed column is filled, and can change', async ({ admin }) => {
    const t = await tasks(admin)
    const asha = await makePerson({ full_name: 'Asha Made-up', email: 'asha.nd@example.test' })
    const ravi = await makePerson({ full_name: 'Ravi Made-up', email: 'ravi.nd@example.test' })
    const task = await admin.post<Row>(t.url, { title: 'Sweep', project: 'garden', assignee: asha })
    const saved = await patchDoc<Row>(admin, t.rowUrl(task.row_id), { updated_at: task.updated_at, assignee: ravi })
    expect(saved.assignee).toBe(ravi)
  })

  test('a new assignee in the same save that empties the project is cleared, not refused', async ({ admin }) => {
    const t = await tasks(admin)
    const asha = await makePerson({ full_name: 'Asha Made-up', email: 'asha.nd@example.test' })
    const ravi = await makePerson({ full_name: 'Ravi Made-up', email: 'ravi.nd@example.test' })
    const task = await admin.post<Row>(t.url, { title: 'Sweep', project: 'garden', assignee: asha })
    const saved = await patchDoc<Row>(admin, t.rowUrl(task.row_id), { updated_at: task.updated_at, project: null, assignee: ravi })
    expect({ project: saved.project, assignee: saved.assignee }).toEqual({ project: null, assignee: null })
  })

  test('picking an assignee on a personal task is refused on an edit too', async ({ admin }) => {
    const t = await tasks(admin)
    const asha = await makePerson({ full_name: 'Asha Made-up', email: 'asha.nd@example.test' })
    const task = await admin.post<Row>(t.url, { title: 'Sweep' })
    await expectApiError(patchDoc(admin, t.rowUrl(task.row_id), { updated_at: task.updated_at, assignee: asha }),
      { status: 417, fields: { assignee: 'Pick a project first' } })
  })

})

// A person whose grant reaches only one of the two columns. The rule's own emptying is the platform's,
// not the person's, so it is never refused as a change to a column they may not write.
describe('a needed column and column permissions', () => {
  const ROLE = 'Nd Planner'
  async function setup(admin: Parameters<typeof makeTable>[0], createUser: (o: { roles: string[] }) => Promise<typeof admin>, restricted: 'assignee' | 'project') {
    await makeTable(admin, { name: PROJECT, title_column: 'project_name', columns: ['project_name'] })
    for (const [row_id, project_name] of [['garden', 'Garden'], ['kitchen', 'Kitchen']])
      await admin.post(`/api/table/${encodeURIComponent(PROJECT)}`, { row_id, project_name })
    const t = await makeTable(admin, { name: TASK, columns: [title, project, assignee].map((c) => (c.column_name === restricted ? { ...c, tier: 'restricted' } : c)) })
    await grantRole(admin, { table: [PROJECT, 'Person'], role: ROLE, can_read: true })
    await grantRole(admin, { table: TASK, role: ROLE, can_read: true, can_write: true, can_create: true })
    const user = await createUser({ roles: [ROLE] })
    const asha = await makePerson({ full_name: 'Asha Made-up', email: 'asha.nd@example.test' })
    return { t, user, asha }
  }

  test('a person who may change the project but not the assignee moves a task back to personal', async ({ admin, createUser }) => {
    const { t, user, asha } = await setup(admin, createUser, 'assignee')
    const task = await admin.post<Row>(t.url, { title: 'Sweep', project: 'garden', assignee: asha })
    const saved = await patchDoc<Row>(user, t.rowUrl(task.row_id), { updated_at: task.updated_at, project: null })
    expect(saved.project).toBeNull()
    const stored = await admin.get<Row>(t.rowUrl(task.row_id))
    expect({ project: stored.project, assignee: stored.assignee }).toEqual({ project: null, assignee: null })
  })

  test('the same person saving an old personal task that still has an assignee', async ({ admin, createUser }) => {
    const { t, user, asha } = await setup(admin, createUser, 'assignee')
    const task = await admin.post<Row>(t.url, { title: 'Sweep', project: 'garden', assignee: asha })
    // The assignee from before the rule, with the project gone: written past the save chain.
    const { sql } = await import('../src/db')
    await sql.unsafe(`update ${await (await import('../src/table-engine')).tableRelation(TASK)} set project = null where row_id = $1`, [task.row_id])
    const fresh = await admin.get<Row>(t.rowUrl(task.row_id))
    await patchDoc<Row>(user, t.rowUrl(task.row_id), { updated_at: fresh.updated_at, title: 'Sweep the yard' })
    const stored = await admin.get<Row>(t.rowUrl(task.row_id))
    expect({ title: stored.title, assignee: stored.assignee }).toEqual({ title: 'Sweep the yard', assignee: null })
  })

  test('a person who may change the assignee but not the project', async ({ admin, createUser }) => {
    const { t, user, asha } = await setup(admin, createUser, 'project')
    const ravi = await makePerson({ full_name: 'Ravi Made-up', email: 'ravi.nd@example.test' })
    const inProject = await admin.post<Row>(t.url, { title: 'Sweep', project: 'garden', assignee: asha })
    expect((await patchDoc<Row>(user, t.rowUrl(inProject.row_id), { updated_at: inProject.updated_at, assignee: ravi })).assignee).toBe(ravi)
    const personal = await admin.post<Row>(t.url, { title: 'Dust' })
    await expectApiError(patchDoc(user, t.rowUrl(personal.row_id), { updated_at: personal.updated_at, assignee: ravi }),
      { status: 417, fields: { assignee: 'Pick a project first' } })
    // Moving a task out of its project is not theirs to do, so their assignee stays.
    await expectApiError(patchDoc(user, t.rowUrl(inProject.row_id), { updated_at: (await admin.get<Row>(t.rowUrl(inProject.row_id))).updated_at, project: null }), { status: 403 })
    expect((await admin.get<Row>(t.rowUrl(inProject.row_id))).assignee).toBe(ravi)
  })
})

describe('a needed column, found in review', () => {
  test('an old date, sent back unchanged with the whole row, is emptied, not refused', async ({ admin }) => {
    await makeTable(admin, { name: PROJECT, columns: ['project_name'] })
    const t = await makeTable(admin, { name: TASK, columns: [title, project,
      { column_name: 'due', label: 'Due', column_type: 'Date', needs_column: 'project' },
      { column_name: 'budget', label: 'Budget', column_type: 'Currency', needs_column: 'project' }] })
    const task = await admin.post<Row>(t.url, { title: 'Sweep' })
    // A date and an amount from before the rule, with no project: written past the save chain.
    const { sql } = await import('../src/db')
    const { tableRelation } = await import('../src/table-engine')
    await sql.unsafe(`update ${await tableRelation(TASK)} set due = '2026-12-22', budget = 12.5 where row_id = $1`, [task.row_id])
    const fresh = await admin.get<Row>(t.rowUrl(task.row_id))
    // A form sends the whole row back, the old values as it read them.
    const saved = await patchDoc<Row>(admin, t.rowUrl(task.row_id), { ...fresh, title: 'Sweep the yard' })
    expect({ due: saved.due, budget: saved.budget }).toEqual({ due: null, budget: null })
  })

  test('renaming the needed column keeps the rule', async ({ admin }) => {
    await makeTable(admin, { name: PROJECT, columns: ['project_name'] })
    const t = await makeTable(admin, { name: TASK, columns: [title, project, assignee] })
    await admin.post(`/api/table_def/${encodeURIComponent(TASK)}/rename_column`, { from: 'project', to: 'project_ref' })
    const meta = await admin.get<{ columns: { column_name: string; needs_column?: string | null }[] }>(`/api/table/${encodeURIComponent(TASK)}:meta`)
    expect(meta.columns.find((c) => c.column_name === 'assignee')?.needs_column).toBe('project_ref')
    const asha = await makePerson({ full_name: 'Asha Made-up', email: 'asha.nd@example.test' })
    await expectApiError(admin.post(t.url, { title: 'Sweep', assignee: asha }), { status: 417, fields: { assignee: 'Pick a project first' } })
  })

  test("an app's renameColumn step renames what needs the column", () => {
    const step = operationSchema.parse({ kind: 'renameColumn', table: 'nd.task', from: 'project', to: 'project_ref' })
    const before = [{ name: 'nd.task', columns: [{ column_name: 'project', column_type: 'Data' }, { column_name: 'assignee', column_type: 'Data', needs_column: 'project' }] }]
    const after = replayForward('nd', before as Parameters<typeof replayForward>[1], [step])
    expect(after[0]!.columns.find((c: { column_name: string }) => c.column_name === 'assignee')).toMatchObject({ needs_column: 'project_ref' })
  })
})
