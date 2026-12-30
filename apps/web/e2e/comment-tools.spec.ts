import { test, expect, adminAuth } from './fixtures'

// #1916: what shows at the end of a comment's first line when it is pointed at (Reply, …) used to reach down over the words
// below, and hid part of a number there. Only a laid-out page can show that.

test.use({ viewport: { width: 1280, height: 900 } })

test('what shows on a comment that is pointed at covers none of its words, whatever its kind', async ({ session, request }) => {
  const headers = await adminAuth(request), table = `Comment Tools ${Date.now()}`
  const save = async (data: object) => { const saved = await request.post('/api/save_row', { headers, data }); expect(saved.ok(), await saved.text()).toBe(true); return saved.json() as Promise<{ row_id: string }> }
  expect((await request.post('/api/table_def', { headers, data: { name: table, enable_discussion: true, columns: [{ column_name: 'title', column_type: 'Data', label: 'Title' }] } })).ok()).toBe(true)
  const { row_id } = await save({ table, row: { title: 'Accounts' } })
  const ravi = await save({ table: 'Person', row: { email: `ravi-${Date.now()}@example.test`, full_name: 'Ravi Nair', enabled: true, roles: [{ role: 'System Manager' }] } })
  const words = 'As of now, 42 accounts are linked to people, and 17 are not. '.repeat(12)
  for (const more of [{ kind: 'Comment' }, { kind: 'Note' }, { kind: 'Decision' }, { kind: 'Question', asked_of: ravi.row_id }]) await save({ table: 'Comment', row: { ref_table: table, ref_name: row_id, content: words, ...more } })

  await session
    .visit(`/featherbase/admin/table/${encodeURIComponent(table)}/row/${row_id}`)
    .click('Activity')
    .step('each kind, pointed at', async ({ page }) => {
      const entries = page.locator('article', { has: page.getByTestId('comment-content') })
      await expect(entries).toHaveCount(4)
      for (const entry of await entries.all()) {
        await entry.hover()
        const more = entry.getByRole('button', { name: 'More', exact: true })
        await expect(more).toBeVisible()
        const tools = (await more.locator('xpath=ancestor::div[1]').boundingBox())!, text = (await entry.getByTestId('comment-content').boundingBox())!
        expect(tools.y + tools.height, (await entry.getAttribute('aria-label'))!).toBeLessThanOrEqual(text.y)
      }
    })
})
