import { test, expect } from '../e2e/fixtures'

// #1757, in a real browser from start to end: an app is made, opens its own workspace, gets a page, a change to the
// page's code, and a Table made with Featherbase's own Table builder; a row opens inside the app; and the app is
// shown as the code it becomes. Made-up data.
const APP = '/featherbase/app/shop_planning'
const CODE = `import { PageHeader, TableList } from '@featherbase/ui-kit'
import { useRows } from '@featherbase/sdk'

export default function ReorderPlan() {
  const lines = useRows('Reorder Line')
  return (
    <>
      <PageHeader title="Reorder Plan" status={\`\${lines.rows.length} lines to reorder\`} />
      <TableList table="Reorder Line" />
    </>
  )
}
`

test('an app is made, built up and shown as code', async ({ page, session }) => {
  test.setTimeout(120_000)
  await session.visit('/featherbase/admin')

  // Made where people switch between apps; it opens at once, with a sidebar of its own.
  await page.getByRole('button', { name: /^Switch application/ }).first().click()
  await page.getByTestId('app-switcher-new').click()
  await page.getByRole('textbox', { name: 'Title' }).fill('Shop Planning')
  await page.getByRole('button', { name: 'Make App' }).click()
  await expect(page).toHaveURL(new RegExp(`${APP}$`))
  await expect(page.getByTestId('made-app-start')).toBeVisible()
  await expect(page.getByTestId('made-app-nav')).toContainText('Nothing here yet')
  await expect(page.getByTestId('settings-link')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/made-app-1-start.png' })

  // A Table, with Featherbase's own builder, inside the app: it lands in the sidebar.
  await page.getByTestId('made-app-build').getByRole('link', { name: 'New Table' }).click()
  await expect(page).toHaveURL(new RegExp(`${APP}/new-table$`))
  await expect(page.getByTestId('dt-module')).toHaveValue('Shop Planning')
  await page.getByTestId('dt-name').fill('Reorder Line')
  await page.getByPlaceholder('e.g. Date of Birth').first().fill('Item')
  await page.getByTestId('dt-create').click()
  await expect(page).toHaveURL(new RegExp(`${APP}/table/reorder-line`))
  await expect(page.getByTestId('made-app-nav').getByRole('link', { name: 'Reorder Line' })).toBeVisible()

  // A row, made on the Admin's own form, inside the app.
  await page.getByTestId('list-new').click()
  await expect(page).toHaveURL(new RegExp(`${APP}/table/reorder-line/new`))
  await page.getByLabel('Item').fill('Notebook A5')
  await page.getByRole('button', { name: /^Save/ }).first().click()
  await expect(page).toHaveURL(new RegExp(`${APP}/table/reorder-line/row/`))
  await expect(page.getByTestId('made-app-nav')).toBeVisible()

  // A page: a name, and it is in the sidebar and open, as a draft.
  await page.getByTestId('made-app-build').getByRole('button', { name: 'New Page' }).click()
  // Opened from the sidebar, the dialog is still the page's own: centred, at its full width.
  const asked = page.getByRole('dialog', { name: 'New Page' })
  expect((await asked.boundingBox())!.width).toBeGreaterThan(400)
  await asked.getByRole('textbox', { name: 'Title' }).fill('Reorder Plan')
  await page.getByRole('button', { name: 'Make Page' }).click()
  await expect(page).toHaveURL(new RegExp(`${APP}/page/reorder-plan$`))
  const drawn = page.frameLocator('[data-testid="page-frame"]')
  await expect(drawn.getByRole('heading', { name: 'Reorder Plan' })).toBeVisible()
  await expect(page.getByTestId('made-app-nav').getByRole('link', { name: /Reorder Plan/ })).toContainText('Draft')

  // Its code, changed in the browser: a mistake is refused by its line, and the right code is drawn at once.
  await page.getByRole('button', { name: 'Edit Code' }).click()
  const code = page.getByRole('textbox', { name: "The page's code" })
  await code.fill(CODE.replace("'Reorder Line')", "'Reorder Lines')"))
  await page.getByRole('button', { name: 'Save Draft' }).click()
  await expect(page.getByTestId('page-code-mistakes')).toContainText('Line 5: there is no Table "Reorder Lines"')
  await code.fill(CODE)
  await page.getByRole('button', { name: 'Save Draft' }).click()
  await expect(drawn.getByText('1 lines to reorder')).toBeVisible()
  await expect(drawn.getByRole('row', { name: /Notebook A5/ })).toBeVisible()
  await page.screenshot({ path: 'test-results/made-app-2-page.png' })

  // Published, it is no draft in the sidebar either.
  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByTestId('made-app-nav').getByRole('link', { name: /Reorder Plan/ })).not.toContainText('Draft')

  // A record on the page opens inside the app.
  await drawn.getByRole('row', { name: /Notebook A5/ }).getByRole('link').first().click()
  await expect(page).toHaveURL(new RegExp(`${APP}/table/reorder-line/row/`))
  await expect(page.getByTestId('made-app-nav')).toBeVisible()
  await page.screenshot({ path: 'test-results/made-app-3-row.png' })

  // So does a person named on the row, and a Table found with Search or Command.
  await page.getByRole('link', { name: 'Administrator' }).first().click()
  await expect(page).toHaveURL(new RegExp(`${APP}/.*person`, 'i'))
  await expect(page.getByTestId('made-app-nav')).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.keyboard.type('Reorder Line')
  await page.getByRole('option', { name: /Reorder Line/ }).first().click()
  await expect(page).toHaveURL(new RegExp(`${APP}/table/reorder-line`))
  await expect(page.getByTestId('made-app-nav')).toBeVisible()

  // Arrange Sidebar: each row can be read and renamed, and a new name shows in the sidebar.
  await page.getByTestId('made-app-build').getByRole('button', { name: 'Arrange Sidebar' }).click()
  const arrange = page.getByRole('dialog', { name: 'Arrange Sidebar' })
  const label = arrange.getByRole('textbox', { name: 'Label of Reorder Line' })
  expect((await label.boundingBox())!.width).toBeGreaterThan(200)
  await page.screenshot({ path: 'test-results/made-app-5-arrange.png' })
  await label.fill('Lines')
  await arrange.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByTestId('made-app-nav').getByRole('link', { name: 'Lines' })).toBeVisible()

  // The app as code: the same page file, and the Table in the manifest.
  await page.getByTestId('made-app-build').getByRole('link', { name: 'Save As Code' }).click()
  await expect(page.getByTestId('code-file')).toContainText('"name": "shop_planning"')
  await expect(page.getByTestId('code-file')).toContainText('"entryTable": "Reorder Line"')
  await page.getByRole('button', { name: 'src/pages/reorder-plan.tsx' }).click()
  await expect(page.getByTestId('code-file')).toHaveText(CODE)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download Zip' }).click()
  const zip = await download
  expect(zip.suggestedFilename()).toBe('shop_planning.zip')
  // Kept beside the screenshots, for whoever wants to build the folder it holds.
  await zip.saveAs('test-results/shop_planning.zip')
  await page.screenshot({ path: 'test-results/made-app-4-code.png' })

  // The app is listed where people switch, and the Admin is one choice away.
  await page.getByRole('button', { name: /^Switch application/ }).first().click()
  await expect(page.getByRole('menuitemradio', { name: /Shop Planning/ }).or(page.getByRole('menuitem', { name: /Shop Planning/ })).first()).toBeVisible()
  await page.getByTestId('app-switcher-menu').getByText('Featherbase', { exact: true }).click()
  await expect(page).toHaveURL(/\/featherbase\/admin$/)
  await expect(page.getByTestId('settings-link')).toBeVisible()
  await expect(page.getByTestId('made-app-nav')).toHaveCount(0)

  // And back: the app is one of the apps.
  await page.getByRole('button', { name: /^Switch application/ }).first().click()
  await page.getByTestId('app-switcher-item').filter({ hasText: 'Shop Planning' }).click()
  await expect(page).toHaveURL(new RegExp(`${APP}`))
  await expect(page.getByTestId('made-app-nav').getByRole('link', { name: 'Lines' })).toBeVisible()
})
