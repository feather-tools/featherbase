// tables-and-fields: a column that needs another column filled first, judged on
// every save (the trigger chain) and when it is declared. Made-up data: a task
// Table whose assignee needs the project.
import { describe, expect } from 'vitest'
import { test, patchDoc } from '../pg-test'
import { expectApiError, makePerson, makeTable, type TableRef } from '../fixtures'
import { scenarioFor } from '../scenario'

const scenario = scenarioFor(test, 'tables-and-fields')
type Row = Record<string, unknown> & { row_id: string; updated_at: string }

const TASK = 'Nc Task'
const PROJECT = 'Nc Project'
const columns = (needs: boolean) => [
  { column_name: 'title', column_type: 'Data' },
  { column_name: 'project', label: 'Project', column_type: 'Reference', reference_table: PROJECT },
  { column_name: 'assignee', label: 'Assignee', column_type: 'Reference', reference_table: 'Person', ...(needs ? { needs_column: 'project' } : {}) },
]

async function taskTable(admin: Parameters<typeof makeTable>[0], needs = true): Promise<TableRef> {
  await makeTable(admin, { name: PROJECT, title_column: 'project_name', columns: ['project_name'] })
  await admin.post(`/api/table/${encodeURIComponent(PROJECT)}`, { row_id: 'garden', project_name: 'Garden' })
  return makeTable(admin, { name: TASK, columns: columns(needs) })
}

describe('tables-and-fields: a column needs another column', () => {
  scenario('Assigning a personal task is refused', async ({ admin }, step) => {
    let tasks!: TableRef
    let asha = ''
    await step('a task table whose assignee needs the project', async () => {
      tasks = await taskTable(admin)
      asha = await makePerson({ full_name: 'Asha Made-up', email: 'asha.nc@example.test' })
    })
    let save!: Promise<unknown>
    await step('the user saves a task with no project, assigned to Asha', () => {
      save = admin.post(tasks.url, { title: 'Water the plants', assignee: asha })
    })
    await step('the save is refused with "Pick a project first" on the assignee', async () => {
      await expectApiError(save, { status: 417, fields: { assignee: 'Pick a project first' } })
    })
  })

  scenario('Moving a task out of its project clears its assignee', async ({ admin }, step) => {
    let tasks!: TableRef
    let task!: Row
    await step('a task table whose assignee needs the project', async () => { tasks = await taskTable(admin) })
    await step('a task in the project Garden, assigned to Asha', async () => {
      const asha = await makePerson({ full_name: 'Asha Made-up', email: 'asha.nc@example.test' })
      task = await admin.post<Row>(tasks.url, { title: 'Water the plants', project: 'garden', assignee: asha })
      expect(task.assignee).toBe(asha)
    })
    let saved!: Row
    await step("the user empties the task's project", async () => {
      saved = await patchDoc<Row>(admin, tasks.rowUrl(task.row_id), { updated_at: task.updated_at, project: null })
    })
    await step('the task is saved with no project and no assignee', () => {
      expect({ project: saved.project, assignee: saved.assignee }).toEqual({ project: null, assignee: null })
    })
  })

  scenario('A personal task keeps no old assignee', async ({ admin }, step) => {
    let tasks!: TableRef
    let task!: Row
    await step('a task table whose assignee needs the project', async () => { tasks = await taskTable(admin, false) })
    await step('a personal task that was assigned to Asha before the assignee needed the project', async () => {
      const asha = await makePerson({ full_name: 'Asha Made-up', email: 'asha.nc@example.test' })
      task = await admin.post<Row>(tasks.url, { title: 'Water the plants', assignee: asha })
      await admin.put(tasks.defUrl, { columns: columns(true) })
    })
    let saved!: Row
    await step("the user changes the task's title", async () => {
      saved = await patchDoc<Row>(admin, tasks.rowUrl(task.row_id), { updated_at: task.updated_at, title: 'Water the roses' })
    })
    await step('the task is saved with the new title and no assignee', () => {
      expect({ title: saved.title, assignee: saved.assignee }).toEqual({ title: 'Water the roses', assignee: null })
    })
  })

  scenario('A column that needs a missing column', async ({ admin }, step) => {
    let def!: Record<string, unknown>
    await step('a task table whose assignee is declared to need a column named "team"', () => {
      def = { name: TASK, columns: [columns(false)[0], { ...columns(false)[2], needs_column: 'team' }] }
    })
    await step('the task table has no such column', () => {
      expect((def.columns as { column_name: string }[]).map((c) => c.column_name)).not.toContain('team')
    })
    let save!: Promise<unknown>
    await step('the table is saved', () => { save = admin.post('/api/table_def', def) })
    await step('it is refused, naming the assignee and "team"', async () => {
      await expectApiError(save, { status: 417, fields: { assignee: 'Assignee needs team, which is not a column of this Table' } })
    })
  })
})
