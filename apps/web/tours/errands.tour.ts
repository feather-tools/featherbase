// An ordinary day of errands. Asha adds them, talks about one with Ravi, puts what matters on the top, and finds her way
// back from another app. The app's page only names its Table, so all of it is what the platform brings to any app: the box
// that adds, the keys that send, files in comments, one person's history, sorting, stars, and the top of the sidebar.
//
// Each promise by itself is tested where it is decided: which button the keys press in finish-key.test.tsx, where they are
// shown in finish-hint.test.tsx, the box in add-box.test.tsx, files in attach-files.test.tsx and the server's
// record-files.test.ts, the list in record-list.test.tsx, scenarios/shared-list.test.tsx, starred-first.test.tsx and list-stars.test.tsx, the sidebar in app-recents.test.tsx.
import { fileURLToPath } from 'node:url'
import { ADMIN, ensureApp, ensurePerson, expect, tour, type Person } from './tour'

const ASHA: Person = { user: 'asha@errands.example', password: 'tour-asha-pw', fullName: 'Asha Menon' }
const RAVI: Person = { user: 'ravi@errands.example', password: 'tour-ravi-pw', fullName: 'Ravi Nair' }
const DRAFT = fileURLToPath(new URL('./data/lease-draft.txt', import.meta.url))
const ERRANDS = '/errands/', TITLES = '[data-testid=table] [data-row] [data-record-link]'

tour('Asha goes through her errands', async ({ story, request }) => {
  await ensureApp(request, 'errands', {
    'Metadata Override': [{ table_name: 'errands.errand', property: 'enable_discussion', value: 'true' }],
    'Permission': ['read', 'create'].map((operation) => ({ ref_table: 'Comment', role: 'Errand Runner', operation })),
    'errands.errand': [{ title: 'Pay the electricity bill', stage: 'To Do' }, { title: 'Fix the gate', stage: 'To Do' }],
  })
  await ensureApp(request, 'tickets')
  await ensurePerson(request, { ...ASHA, roles: ['Errand Runner'] })
  await ensurePerson(request, { ...RAVI, roles: ['Errand Runner'] })
  const s = await story(ASHA)
  /** The list, from the top. */
  const listed = (...titles: string[]) => s.step(`The list is ${titles.join(', ')}`, () => expect(s.page.locator(TITLES)).toHaveText(titles))

  await s.chapter('She writes down what she has to do', 20_000, async () => {
    await s.step('One after another, without the mouse', async () => {
      await s.session.visit(ERRANDS).assertText('Fix the gate').fillIn('Add an errand', 'Order the racks').pressKey('Enter')
        .assertHas('[data-added]', { text: 'Order the racks' })
        .fillIn('Add an errand', 'Agree the lease').pressKey('Enter')
    })
    await s.step('The last one stands out and is open; the one before no longer does', async () => {
      await s.session.assertHas('[data-added]', { text: 'Agree the lease', count: 1 }).assertHas('[data-testid=beside] h2', { text: 'Agree the lease' })
    })
  })

  await s.chapter('She talks about the lease', 25_000, async () => {
    const say = async (words: string) => {
      await s.session.clickButton('Write a comment')
      await s.page.getByTestId('comment-input').fill(words)
    }
    const send = () => s.page.getByTestId('comment-input').press('Control+Enter')
    await s.step('She writes what she knows, drops the draft on it, and sends it with the keys', async () => {
      await say('The landlord sent this')
      // One thin line round the box: no second one inside it, and no ring.
      await s.page.mouse.move(0, 0)
      const lines = await s.page.locator('section[aria-label=Write]').evaluate((section) => [...section.querySelectorAll<HTMLElement>('div:has(textarea), textarea')]
        .map((part) => getComputedStyle(part)).filter((look) => parseFloat(look.borderTopWidth) > 0 || (look.outlineStyle !== 'none' && parseFloat(look.outlineWidth) > 0) || /[1-9]px/.test(look.boxShadow)).map((look) => look.borderTopWidth))
      expect(lines).toEqual(['1px'])
      await s.session.dropFile('[data-testid=activity-timeline]', DRAFT).assertText('lease-draft.txt')
      await send()
      await s.session.refuteHas('[data-testid=comment-input]').assertText('The landlord sent this').assertText('lease-draft.txt')
    })
    await s.step('Ravi sees both, and answers', async () => {
      s.show(await s.as(RAVI))
      await s.session.visit(ERRANDS).clickLink('Agree the lease').assertText('The landlord sent this').assertText('lease-draft.txt')
      await say('Two years is too long')
      await send()
      await s.session.refuteHas('[data-testid=comment-input]').assertText('Two years is too long')
    })
    await s.step('Later she looks for what she did herself', async () => {
      s.show(s.lead)
      await s.session.visit(ERRANDS).clickLink('Agree the lease').assertText('Two years is too long')
        .clickButton('View').within('[role=group][aria-label=By]', (by) => by.clickButton('Me'))
      await expect(s.page.getByText('The landlord sent this')).toBeVisible()
      await expect(s.page.getByText('Two years is too long')).toBeHidden()
    })
  })

  await s.chapter('She puts what matters on the top', 20_000, async () => {
    await s.step('The newest first, as in her mail', async () => {
      await s.session.visit(ERRANDS).clickButton('Sort').within('[role=menu]', (menu) => menu.click('Created'))
      await listed('Agree the lease', 'Order the racks', 'Fix the gate', 'Pay the electricity bill')
    })
    await s.step('The bill must not be forgotten: a star, and starred first', async () => {
      await s.session.clickButton('Star: Pay the electricity bill').clickButton('Sorted by Created, descending').within('[role=menu]', (menu) => menu.click('Starred First'))
      await listed('Pay the electricity bill', 'Agree the lease', 'Order the racks', 'Fix the gate')
    })
    await s.step('It is still there when she comes back', async () => {
      await s.session.reload()
      await listed('Pay the electricity bill', 'Agree the lease', 'Order the racks', 'Fix the gate')
    })
    await s.step('In a smaller window, the box that adds leaves her the search', async () => {
      const size = s.page.viewportSize()!
      // An open errand beside the list leaves it the least room. The click is only tried: it fails where something lies over it.
      for (let width = 1000; width <= 1200; width += 20) {
        await s.page.setViewportSize({ ...size, width })
        await s.page.getByTestId('search').click({ trial: true, timeout: 3000 })
      }
      await s.page.setViewportSize(size)
    })
    await s.step("Ravi's list is as it was", async () => {
      s.show(await s.as(RAVI))
      await s.session.visit(ERRANDS)
      await expect(s.page.locator(TITLES).first()).not.toHaveText('Pay the electricity bill')
      await s.session.refuteHas('[data-testid=star][aria-pressed=true]')
      s.show(s.lead)
    })
  })

  await s.chapter('She asks for help in another app, and comes back', 25_000, async () => {
    await s.step('While she writes, the keys that raise the ticket stand beside its button, over nothing', async () => {
      await s.session.visit('/tickets/')
      await s.page.getByTestId('raise-box').fill('The gate needs a welder')
      await s.page.getByTestId('raise-box').press('Enter')
      await s.page.getByTestId('new-message').fill('The lower hinge is broken')
      await s.session.assertHas('[data-testid=finish-hint]', { text: 'Enter to raise ticket' })
      const hint = (await s.page.getByTestId('finish-hint').boundingBox())!
      const covered = await s.page.locator('dialog button, [role=dialog] button, form button').evaluateAll((buttons, at) => buttons.filter((button) => {
        const box = button.getBoundingClientRect()
        return box.width && box.left < at.x + at.width && box.right > at.x && box.top < at.y + at.height && box.bottom > at.y
      }).map((button) => button.textContent), hint)
      expect(covered).toEqual([])
    })
    await s.step('They raise it', async () => {
      await s.page.getByTestId('new-message').press('Control+Enter')
      await s.session.refuteHas('[data-testid=finish-hint]').assertHas('[data-testid=row]', { text: 'The gate needs a welder' })
    })
    await s.step('Her errands are one press away, from the top of this sidebar too', async () => {
      const top = s.page.locator('featherbase-sidebar').getByTestId('sidebar-personal')
      await expect(top.getByTestId('sidebar-starred')).toContainText('1')
      await top.getByTestId('sidebar-recents').getByRole('link', { name: /Agree the lease/ }).click()
      await s.session.assertText('The landlord sent this')
    })
  })

  await s.chapter('The administrator adds what the notes should say', 15_000, async () => {
    await s.step('In the Admin the same keys save the record, and its bar says so', async () => {
      await s.as({ ...ADMIN, fullName: 'Administrator' })
      await s.session.visit('/featherbase/admin/table/errands.errand/row/ERR-001')
      const notes = s.page.locator('textarea[data-field=notes]')
      await notes.fill('Due on the tenth')
      await s.session.assertHas('[data-testid=form-unsaved-bar]', { text: 'Enter to save' })
      await notes.press('Control+Enter')
      await s.session.refuteHas('[data-testid=form-unsaved-bar]').reload()
      await expect(notes).toHaveValue('Due on the tenth')
    })
  })
})
