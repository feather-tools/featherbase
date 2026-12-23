import { test, expect, adminAuth } from '../e2e/fixtures'
import { PAGE_STARTER } from 'shared'

// #1410: what only a real browser can witness: the frame loads the platform's
// modules, draws the page an agent starts from, and a changed page shows in
// the window that has it open.

test('the page to start from works in its frame, and a change to it shows without a reload', async ({ page, request, session }) => {
  const headers = await adminAuth(request)
  const send = async (method: 'post' | 'patch', path: string, data: unknown) => {
    const answer = await request[method](path, { headers, data })
    expect(answer.ok(), await answer.text()).toBe(true)
    return answer.json()
  }
  await send('post', '/api/table_def', {
    name: 'Task', module: 'To Do', title_column: 'title',
    columns: [
      { column_name: 'title', label: 'Title', column_type: 'Data', reqd: true },
      { column_name: 'status', label: 'Status', column_type: 'Choice', choices: 'Open\nDone' },
      { column_name: 'assigned_to', label: 'Assigned To', column_type: 'Reference', reference_table: 'Person' },
      { column_name: 'due_on', label: 'Due On', column_type: 'Date' },
    ],
  })
  for (const title of ['Order new price tags', 'Call the electrician']) await send('post', '/api/table/Task', { title, status: 'Open', due_on: new Date().toISOString().slice(0, 10) })
  const saved = await send('post', '/api/table/Page', { row_id: 'to-do', title: 'To Do', module: 'To Do', draft_html: PAGE_STARTER })

  await session.visit('/featherbase/admin/page/to-do')
  const drawn = page.frameLocator('[data-testid="page-frame"]')
  await expect(drawn.locator('#week')).toHaveText('2')

  await drawn.getByRole('row', { name: /Call the electrician/ }).getByRole('button', { name: 'Mark Done' }).click()
  await expect(drawn.getByRole('row', { name: /Call the electrician/ })).toHaveCount(0)
  await expect(drawn.locator('#week')).toHaveText('1')

  // A button the page wrote, drawn by the shell; what it chose is in the shell's address.
  await page.getByRole('button', { name: 'Only Mine' }).click()
  await expect(drawn.getByRole('row', { name: /Order new price tags/ })).toHaveCount(0)
  expect(new URL(page.url()).searchParams.get('mine')).toBe('yes')

  await send('patch', '/api/table/Page/to-do', { draft_html: PAGE_STARTER.replace('Due This Week', 'Due In Seven Days'), updated_at: saved.updated_at })
  await expect(drawn.getByText('Due In Seven Days')).toBeVisible()
})
