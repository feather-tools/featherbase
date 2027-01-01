import { test, expect, adminAuth, type Page } from './fixtures'

// #1991: what only a real browser and a real keyboard can witness. "Leave without saving?" keeps the keyboard until
// it is answered: Tab and Shift+Tab never reach the page behind, Escape answers Stay wherever the focus was, the focus
// goes back to where it was, and the window is drawn over everything on the page.

test.use({ viewport: { width: 1280, height: 800 } })

/** Where the focus is: in the question, or on the page behind it. */
const focusIn = (page: Page) => page.evaluate(() => {
  const at = document.activeElement
  const question = document.querySelector('[data-testid="unsaved-leave-dialog"]')
  return { inQuestion: !!question && !!at && question.contains(at), on: at?.textContent?.trim() || at?.tagName || '' }
})

const TABLE = 'Leave Question Desk'
const listLink = (page: Page) => page.getByTestId('breadcrumbs').getByRole('link', { name: TABLE })

/** Edits the form and tries to leave by the breadcrumb, so the question opens. */
async function askToLeave(page: Page) {
  await page.getByLabel('Note').fill('Changed and not saved')
  await expect(page.getByTestId('save-state')).toContainText('Not saved')
  await listLink(page).click()
  await expect(page.getByTestId('unsaved-leave-dialog')).toBeVisible()
}

test('"Leave without saving?" holds the keyboard, answers Escape from anywhere and gives the focus back', async ({ session, request }) => {
  const headers = await adminAuth(request)
  const made = await request.post('/api/table_def', { headers, data: { name: TABLE, id_pattern: 'prompt', title_column: 'label', columns: [
    { column_name: 'label', column_type: 'Data' }, { column_name: 'note', column_type: 'Data' },
  ] } })
  // A second run on the same database finds the Table already there.
  expect([200, 201, 409]).toContain(made.status())
  const row_id = `D-${Date.now()}`
  const saved = await request.post(`/api/table/${encodeURIComponent(TABLE)}`, { headers, data: { row_id, label: 'First', note: 'old' } })
  expect(saved.ok()).toBe(true)

  await session
    .visit(`/featherbase/admin/table/${encodeURIComponent(TABLE)}/row/${encodeURIComponent(row_id)}`)
    .step('an unsaved edit, then a link away, opens the question with the focus on Stay', async ({ page }) => {
      await askToLeave(page)
      await expect(page.getByRole('alertdialog', { name: 'Leave without saving?' })).toBeVisible()
      await expect(page.getByRole('alertdialog')).toHaveAccessibleDescription("Your changes to this form haven't been saved.")
      await expect(page.getByRole('button', { name: 'Stay' })).toBeFocused()
    })
    .step('Tab, six times, never leaves the question; nor does Shift+Tab', async ({ page }) => {
      const seen: string[] = []
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab')
        const at = await focusIn(page)
        expect(at, `Tab ${i + 1}`).toMatchObject({ inQuestion: true })
        seen.push(at.on)
      }
      expect(new Set(seen)).toEqual(new Set(['Stay', 'Leave without saving']))
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Shift+Tab')
        expect(await focusIn(page), `Shift+Tab ${i + 1}`).toMatchObject({ inQuestion: true })
      }
    })
    .step('the question is drawn over the whole page: every corner and the top bar are under it', async ({ page }) => {
      const under = await page.evaluate(() => {
        const question = document.querySelector('[data-testid="unsaved-leave-dialog"]')!
        const cover = question.parentElement!
        return [[4, 4], [window.innerWidth - 4, 4], [4, window.innerHeight - 4], [window.innerWidth - 4, window.innerHeight - 4], [window.innerWidth / 2, 24]]
          .map(([x, y]) => cover.contains(document.elementFromPoint(x, y)))
      })
      expect(under).toEqual([true, true, true, true, true])
    })
    .step('the page behind does not scroll while it is open', async ({ page }) => {
      expect(await page.evaluate(() => [getComputedStyle(document.documentElement).overflowY, getComputedStyle(document.body).overflowY].includes('hidden'))).toBe(true)
    })
    .step('Escape answers Stay even when the focus is not in the question: the edit is kept and the focus is back on the link', async ({ page }) => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('unsaved-leave-dialog')).toHaveCount(0)
      await expect(page.getByTestId('save-state')).toContainText('Not saved')
      await expect(listLink(page)).toBeFocused()
    })
    .step('a click outside the question answers Stay too', async ({ page }) => {
      const link = listLink(page)
      await link.click()
      await expect(page.getByTestId('unsaved-leave-dialog')).toBeVisible()
      await page.mouse.click(20, 400)
      await expect(page.getByTestId('unsaved-leave-dialog')).toHaveCount(0)
      await expect(link).toBeFocused()
    })
    .step('Leave without saving leaves', async ({ page }) => {
      await listLink(page).click()
      await page.getByRole('button', { name: 'Leave without saving' }).click()
      await expect(page.getByTestId('form-view')).toHaveCount(0)
    })
})
