// The bell, on an ordinary day (#1669). Ravi works in the app Shifts and runs errands in another. Asha hands him two swaps;
// he sees them on the bell without leaving his page, opens one beside the list, goes on to the other app with the list
// still open, and comes back to where he was. What a notice says and who may read it is tested in the server's
// notices.test.ts and scenarios/the-bell.test.ts; what the screen decides, in apps/web/test/bell.test.tsx.
import type { APIRequestContext, Page } from '@playwright/test'
import { ensureApp, ensurePerson, expect, tour, type Person } from './tour'

const RAVI: Person = { user: 'ravi@shifts.example', password: 'tour-ravi-pw', fullName: 'Ravi Nair' }
const ASHA: Person = { user: 'asha@shifts.example', password: 'tour-asha-pw', fullName: 'Asha Rao' }
const FRIDAY = 'Friday, 10 am to 12 noon', SUNDAY = 'Sunday, 2 pm to 6 pm'
/** Shifts' daily reminder first goes out just after it is installed, to whoever is there. It is not in this story: Dev, who
 *  was there before, says when it has, and Ravi's is read by then. */
const DEV: Person = { user: 'dev@shifts.example', password: 'tour-dev-pw', fullName: 'Dev Pillai' }
const PANEL = '[data-testid="bell-panel"]', CARD = '[aria-label="Newest Notifications"]', NOTICE = '[data-testid="notice"]'

/** The list stands between the sidebar and the page, over neither. */
const besideThePage = (page: Page) => expect(async () => {
  const list = (await page.locator(PANEL).boundingBox())!, main = (await page.locator('main').boundingBox())!
  expect(list.x).toBeGreaterThanOrEqual(56)
  expect(main.x).toBeGreaterThanOrEqual(list.x + list.width)
  expect(main.width).toBeGreaterThan(300)
}).toPass()

async function afterTheReminder(request: APIRequestContext) {
  const signIn = async ({ user, password }: Person) => {
    const { token } = await (await request.post('/api/login', { data: { usr: user, pwd: password } })).json() as { token: string }
    return { headers: { Authorization: `Bearer ${token}` } }
  }
  const newest = async (as: Awaited<ReturnType<typeof signIn>>) => ((await (await request.get('/api/notices?limit=1', as)).json()) as { notices: { id: string }[] }).notices[0]?.id
  const dev = await signIn(DEV), ravi = await signIn(RAVI)
  await expect.poll(() => newest(dev), { timeout: 60_000 }).toMatch(/./)
  const up_to = await newest(ravi)
  if (up_to) await request.put('/api/notices/read', { ...ravi, data: { up_to, read: true } })
}

tour('Ravi hears of his swaps from the bell, whichever app he is in', async ({ story, request }) => {
  await ensurePerson(request, { ...DEV, roles: [] })
  await ensureApp(request, 'errands')
  await ensureApp(request, 'shifts', { 'shifts.swap': [{ title: FRIDAY }, { title: SUNDAY }] })
  await ensurePerson(request, { ...RAVI, roles: ['Shift Worker', 'Errand Runner'] })
  await ensurePerson(request, { ...ASHA, roles: ['Shift Worker', 'Shift Lead', 'System Manager'] })
  await afterTheReminder(request)
  const s = await story(RAVI)

  await s.chapter('Asha hands him two swaps', 30_000, async () => {
    await s.session.visit('/shifts/?view=swaps').assertHas('main', { text: FRIDAY }).assertHas('[data-testid="notif-bell"]').refuteHas('[data-testid="unread-count"]')
    await s.as(ASHA)
    for (const swap of [FRIDAY, SUNDAY]) await s.step(`She opens "${swap}" and assigns it to Ravi`, async () => {
      await s.session.visit('/shifts/?view=swaps').within('main', (list) => list.clickLink(swap))
      const record = s.page.getByTestId('open-record')
      await record.getByRole('combobox', { name: 'Assign to' }).fill('Ravi')
      await record.getByRole('button', { name: /^Ravi Nair · ravi@shifts/ }).click()
      await record.getByRole('button', { name: 'Assign', exact: true }).click()
      await expect(record.getByTestId('assignee')).toContainText('Ravi Nair')
    })
    await s.step('The number comes up on his page by itself', async () => {
      s.show(s.lead)
      await s.session.assertHas('[data-testid="unread-count"]', { text: '2' })
    })
  })

  await s.chapter('He looks, without leaving his page', 15_000, async () => {
    await s.step('Resting on the bell shows both; moving away, it is gone', async () => {
      await s.page.getByRole('button', { name: /^Notifications/ }).hover()
      await s.session.assertHas(CARD, { text: FRIDAY }).assertHas(CARD, { text: SUNDAY })
      // Over the gap between the bell and the card, and into it.
      const card = (await s.page.locator(CARD).boundingBox())!
      await s.page.mouse.move(card.x + 40, card.y + card.height / 2, { steps: 12 })
      await s.session.assertHas(CARD, { text: SUNDAY })
      await s.page.mouse.move(900, 700)
      await s.session.refuteHas(CARD).assertHas('[data-testid="unread-count"]', { text: '2' })
    })
    await s.step('He presses the bell, and opens Friday: it opens in Shifts, and the list stays beside it', async () => {
      await s.session.clickButton('Notifications, 2 unread')
      await besideThePage(s.page)
      // Whatever a row holds scrolls with the list. The words for a screen reader once did not, and a long list made the
      // page itself so long that the bell scrolled away.
      expect(await s.page.locator(PANEL).evaluate((panel) => {
        const held = [...panel.querySelectorAll<HTMLElement>('li .sr-only')].map((words) => words.offsetParent)
        return held.length > 0 && held.every((by) => by !== panel && panel.contains(by))
      })).toBe(true)
      await s.session.within(PANEL, (list) => list.clickLink(FRIDAY))
      await s.session.assertHas('[data-testid="open-record"]', { text: FRIDAY }).assertHas('[data-testid="unread-count"]', { text: '1' }).assertHas(PANEL, { text: 'Back To Swaps' })
    })
  })

  await s.chapter('He goes on to his errands, and back', 20_000, async () => {
    await s.step('In the other app the list is still open', async () => {
      await s.session.visit('/errands/').assertText('All Errands').assertHas(`${PANEL} ${NOTICE}`, { text: SUNDAY })
      await besideThePage(s.page)
    })
    await s.step('He ticks the rest, thinks again, and takes it back', async () => {
      await s.session.clickButton('Mark All As Read').assertText('1 marked as read').refuteHas('[data-testid="unread-count"]')
        .clickButton('Undo').assertHas('[data-testid="unread-count"]', { text: '1' })
    })
    await s.step('Back To Swaps closes the list and leads to where he was', async () => {
      await s.session.clickButton('Back To Swaps').assertHas('#title', { text: 'Swaps' }).refuteHas(PANEL)
      await s.session.reload().assertHas('#title', { text: 'Swaps' }).assertHas('[data-testid="unread-count"]', { text: '1' }).refuteHas(PANEL)
    })
  })
})
