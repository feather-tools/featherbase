// runtime-pages' scenarios a person reads on screen (#1410). Each test is one
// fenced scenario of the runtime-pages spec, step by step, rendered in jsdom
// against the real in-process server; the rest (who may save, what a wrong
// page is told, an agent) are in apps/server/test/scenarios/. Made-up data: a
// shop that plans next month's reorder.
//
// jsdom loads no frame, so ../page-frame.ts draws the page in the test's own
// document, over the same port. The real frame is checked in
// e2e-served/runtime-pages.spec.ts.
import { resolve } from 'node:path'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, vi } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { pageHref } from 'shared'
import { signPageCallsAs } from '@featherbase/ui-kit'
import { discoverPackages } from 'server/src/runtime-packages'
import { scenarioFor } from 'server/test/scenario'
import { grantRole, makeTable, patchDoc, tableRef } from 'server/test/fixtures'
import { test, expect, renderSession } from '../pg-test'
import { drawFramesHere } from '../page-frame'
import { bridgeRealtime } from '../realtime-bridge'

const scenario = scenarioFor(test, 'runtime-pages')

const PAGE = 'reorder-plan'
const LINE = tableRef('Reorder Line')
type Line = { row_id: string; item: string; planned_qty: number | null }
type CreateUser = (opts?: { roles?: string[] }) => Promise<TestClient>
type Opened = Awaited<ReturnType<typeof open>>

const HELLO = '<p>What to reorder next month</p>'
const LIST = '<fb-list table="Reorder Line" columns="item, sold_qty"></fb-list>'
const ACCEPT = '<fb-list table="Reorder Line" columns="item, planned_qty"><fb-action label="Accept" set="planned_qty = 760" when="planned_qty is blank"></fb-action></fb-list>'

const savePage = (admin: TestClient, html: string, status: 'Draft' | 'Published' = 'Published') =>
  admin.post('/api/table/Page', { row_id: PAGE, title: 'Reorder Plan', module: 'Reorder', [status === 'Draft' ? 'draft_html' : 'html']: html })
const open = (as: TestClient, address = pageHref(PAGE)) => renderSession(address, as)

/** The Table "Reorder Line" with December's lines; nothing is planned yet. */
async function reorderLines(admin: TestClient): Promise<Record<string, string>> {
  await makeTable(admin, { name: 'Reorder Line', module: 'Reorder', title_column: 'item', columns: ['item', 'category', 'sold_qty:Int', 'suggested_qty:Int', 'planned_qty:Int'] })
  const ids: Record<string, string> = {}
  for (const [item, category, sold_qty, suggested_qty] of [['Notebook A5', 'Stationery', 820, 760], ['Gel Pen', 'Stationery', 690, 640], ['Salted Crisps', 'Snacks', 300, 320]] as const)
    ids[item] = (await admin.post<Line>(LINE.url, { item, category, sold_qty, suggested_qty })).row_id
  return ids
}
const planned = async (admin: TestClient, id: string) => (await admin.get<Line>(LINE.rowUrl(id))).planned_qty

/** Someone who can use the Admin and nothing more than `grants` says: a viewer, who may not build Tables. */
async function viewer(admin: TestClient, createUser: CreateUser, grants: Record<string, unknown> & { table: string }): Promise<TestClient> {
  await grantRole(admin, { role: 'Shop Floor', can_read: true, ...grants })
  return createUser({ roles: ['Shop Floor'] })
}
/** A Table that has nothing to do with the reorder plan: reading it opens the Admin to a viewer. */
const shopNotes = (admin: TestClient) => makeTable(admin, { name: 'Shop Note', module: 'Shop', columns: ['note'] })

// No Session verb scopes to a table's row by the record it names, so a row is found with Testing Library.
const row = (name: string) => screen.findByRole('row', { name: new RegExp(name) }, { timeout: 8000 })

/** An app that says which gifts it can give a person, and gives one; it refuses the gift "fail". */
async function giftApp(admin: TestClient) {
  expect(await discoverPackages([resolve('../..', 'test-apps/grant-proof')])).toEqual([])
  await admin.post('/api/install_app', { name: 'grantproof' })
  // A page starts in a new document, so its client asks for the apps' versions again.
  signPageCallsAs({})
}
/** A page with one button, which asks the app for a gift and shows what came back, or why not. */
const giving = (label: string, gift: string) => `<button id="give">${label}</button><p id="said" role="status"></p>
  <script>
    document.getElementById('give').onclick = async () => {
      const said = document.getElementById('said')
      try { said.textContent = JSON.stringify(await fb.run('grantproof/give_gift', { person: 'Asha', gift: '${gift}' })) }
      catch (refusal) { said.textContent = refusal.message }
    }
  </script>`
const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }, { timeout: 8000 }))

let stop: (() => void)[] = []
beforeEach(() => { stop = [bridgeRealtime(), drawFramesHere('toPlan')] })
afterEach(() => { stop.forEach((each) => each()); vi.unstubAllGlobals() })

describe('runtime-pages', () => {
  scenario('The saved page opens with its heading', async ({ admin }, step) => {
    await step('the user may build Tables', () => {})
    await step('the user saves a page titled "Reorder Plan" that holds one line of text', () => savePage(admin, HELLO))
    await step('opening the page shows the heading "Reorder Plan" and that line of text', async () => {
      const { session } = await open(admin)
      await session.within('h1', (heading) => heading.assertExactText('Reorder Plan')).assertText('What to reorder next month')
    })
  })

  scenario('A list without bulk edit', async ({ admin }, step) => {
    let session!: Opened['session']
    await step('a published page "Reorder Plan" that lists "Reorder Line" without bulk edit', async () => {
      await reorderLines(admin)
      await savePage(admin, '<fb-list table="Reorder Line" without="bulk"></fb-list>')
    })
    await step('the user opens the page', async () => { ({ session } = await open(admin)) })
    await step('the user sees the item "Notebook A5"', () => session.assertText('Notebook A5'))
    await step('there is no box to tick beside it', async () => expect(within(await row('Notebook A5')).queryByRole('checkbox')).toBeNull())
    await step('the user can still search the list', async () => {
      const search = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search Reorder Line' })
      await userEvent.type(search, 'Gel{Enter}')
      await session.refuteText('Notebook A5').assertText('Gel Pen')
    })
  })

  scenario('A button on each row saves it', async ({ admin }, step) => {
    let ids!: Record<string, string>
    await step('a published page "Reorder Plan" with a button "Accept" that sets 760 planned', async () => {
      ids = await reorderLines(admin)
      await savePage(admin, ACCEPT)
    })
    await step('the user presses "Accept" on "Notebook A5"', async () => {
      await open(admin)
      within(await row('Notebook A5')).getByRole('button', { name: 'Accept' }).click()
    })
    await step('the row "Notebook A5" of "Reorder Line" has 760 planned', async () => {
      await waitFor(async () => expect(await planned(admin, ids['Notebook A5']!)).toBe(760), { timeout: 5000 })
      // Its condition no longer holds, so the button goes, and the list shows what was saved.
      await waitFor(async () => expect(within(await row('Notebook A5')).queryByRole('button', { name: 'Accept' })).toBeNull(), { timeout: 5000 })
      expect(await row('Notebook A5')).toHaveTextContent('760')
    })
  })

  scenario('A viewer who may not change the row is told so', async ({ admin, createUser }, step) => {
    let ids!: Record<string, string>
    let reader!: TestClient
    let session!: Opened['session']
    await step('a published page "Reorder Plan" with a button "Accept" that sets 760 planned', async () => {
      ids = await reorderLines(admin)
      await savePage(admin, ACCEPT)
    })
    await step('a viewer who may read "Reorder Line" but not change it', async () => { reader = await viewer(admin, createUser, { table: 'Reorder Line' }) })
    await step('the viewer presses "Accept" on "Notebook A5"', async () => {
      ({ session } = await open(reader))
      within(await row('Notebook A5')).getByRole('button', { name: 'Accept' }).click()
    })
    await step('the viewer is told they may not change it', () => session.assertText('You don\'t have write permission on Reorder Line'))
    await step('the row "Notebook A5" of "Reorder Line" still has nothing planned', async () => expect(await planned(admin, ids['Notebook A5']!)).toBeNull())
  })

  scenario('A column the page works out', async ({ admin }, step) => {
    await step('a published page "Reorder Plan" with a column "Still To Plan" worked out by the page', async () => {
      await reorderLines(admin)
      await savePage(admin, `<fb-list table="Reorder Line" columns="item, suggested_qty, planned_qty"><fb-column label="Still To Plan" value="toPlan"></fb-column></fb-list>
        <script>window.toPlan = (row) => row.suggested_qty - (row.planned_qty ?? 0) + ' to plan'</script>`)
    })
    await step('the user opens the page', async () => { await open(admin) })
    await step('"Notebook A5" shows 760 still to plan', async () => {
      expect(await row('Notebook A5')).toHaveTextContent('760 to plan')
      expect(screen.getByRole('columnheader', { name: 'Still To Plan' })).toBeInTheDocument()
    })
  })

  scenario('A page\'s own button saves through the platform', async ({ admin }, step) => {
    let ids!: Record<string, string>
    await step('a published page "Reorder Plan" that draws its own cards from "Reorder Line"', async () => {
      ids = await reorderLines(admin)
      await savePage(admin, `<div id="cards"></div>
        <script>
          const draw = async () => {
            const rows = await fb.list('Reorder Line', { sort: 'item asc' })
            cards.replaceChildren(...rows.map((line) => {
              const card = document.createElement('article'), take = document.createElement('button')
              card.setAttribute('aria-label', line.item)
              take.textContent = 'Take ' + line.suggested_qty
              take.onclick = async () => { await fb.save('Reorder Line', line, { planned_qty: line.suggested_qty }); draw() }
              card.append(line.planned_qty === null ? 'Not planned' : 'Planned ' + line.planned_qty, take)
              return card
            }))
          }
          const cards = document.getElementById('cards')
          draw()
        </script>`)
    })
    await step('the user presses the page\'s own button on the card "Notebook A5"', async () => {
      await open(admin)
      within(await screen.findByRole('article', { name: 'Notebook A5' }, { timeout: 8000 })).getByRole('button', { name: 'Take 760' }).click()
    })
    await step('the row "Notebook A5" of "Reorder Line" has 760 planned', async () => {
      await waitFor(() => expect(screen.getByRole('article', { name: 'Notebook A5' })).toHaveTextContent('Planned 760'), { timeout: 5000 })
      expect(await planned(admin, ids['Notebook A5']!)).toBe(760)
    })
  })

  scenario('A page shows what an app answered', async ({ admin }, step) => {
    await step('an installed app that says which gifts a person can be given', () => giftApp(admin))
    await step('a published page "Reorder Plan" that lists the gifts the app says', () => savePage(admin, `<ul id="gifts" aria-label="Gifts"></ul>
      <script>
        fb.read('grantproof/gift_options', { person: 'Asha' }).then(({ choices }) => {
          for (const { label } of choices) document.getElementById('gifts').appendChild(document.createElement('li')).textContent = label
        })
      </script>`))
    await step('the user opens the page', () => open(admin))
    await step('the user sees "Apples" and "Books" among the gifts', async () => {
      const gifts = await screen.findByRole('list', { name: 'Gifts' }, { timeout: 8000 })
      await within(gifts).findByText('Apples')
      within(gifts).getByText('Books')
    })
  })

  scenario('A page\'s button runs an app\'s action', async ({ admin }, step) => {
    await step('an installed app that gives a person a gift', () => giftApp(admin))
    await step('a published page "Reorder Plan" with a button "Give Books" that asks the app to give them', () => savePage(admin, giving('Give Books', 'b')))
    await step('the user presses "Give Books"', async () => { await open(admin); await press('Give Books') })
    await step('the app has kept the gift', () => waitFor(async () =>
      expect((await admin.get<{ data: object[] }>('/api/table/grantproof.gift?fields=["person","gift"]')).data).toMatchObject([{ person: 'Asha', gift: 'b' }])))
    await step('the page shows what the app answered', () => screen.findByText('{"given":"b"}'))
  })

  scenario('An app\'s refusal reaches the page', async ({ admin }, step) => {
    await step('an installed app that refuses one of its gifts with the words "Not this one"', () => giftApp(admin))
    await step('a published page "Reorder Plan" with a button that asks the app for that gift', () => savePage(admin, giving('Give Another', 'fail')))
    await step('the user presses the button', async () => { await open(admin); await press('Give Another') })
    await step('the page shows "Not this one"', () => screen.findByText('Not this one'))
  })

  scenario('A viewer sees the rows they may read', async ({ admin, createUser }, step) => {
    let reader!: TestClient
    let session!: Opened['session']
    await step('a published page "Reorder Plan" that lists the rows of "Reorder Line"', async () => {
      await reorderLines(admin)
      await savePage(admin, LIST)
    })
    await step('a viewer who may read "Reorder Line"', async () => { reader = await viewer(admin, createUser, { table: 'Reorder Line' }) })
    await step('the viewer opens the page', async () => { ({ session } = await open(reader)) })
    await step('the viewer sees the item "Notebook A5"', () => session.assertText('Notebook A5'))
  })

  scenario('The heading shows without the rows', async ({ admin, createUser }, step) => {
    let stranger!: TestClient
    let session!: Opened['session']
    await step('a published page "Reorder Plan" that lists the rows of "Reorder Line"', async () => {
      await reorderLines(admin)
      await savePage(admin, LIST)
    })
    await step('a viewer who may not read "Reorder Line"', async () => {
      await shopNotes(admin)
      stranger = await viewer(admin, createUser, { table: 'Shop Note' })
    })
    await step('the viewer opens the page', async () => { ({ session } = await open(stranger)) })
    await step('the viewer sees the heading "Reorder Plan"', () => session.within('h1', (heading) => heading.assertExactText('Reorder Plan')))
    await step('the viewer is told they may not see those rows', () => session.assertText('You don\'t have read permission on Reorder Line'))
    await step('the viewer does not see the item "Notebook A5"', () => session.refuteText('Notebook A5'))
  })

  scenario('An open page shows the change', async ({ admin }, step) => {
    await step('the user has the page "Reorder Plan" open, and it says "First plan"', async () => {
      await savePage(admin, '<p>First plan</p>')
      const { session } = await open(admin)
      await session.assertText('First plan')
    })
    await step('an agent changes the page to say "Second plan"', async () => {
      const { updated_at } = await admin.get<{ updated_at: string }>(`/api/pages/${PAGE}`)
      await patchDoc(admin, `/api/table/Page/${PAGE}`, { draft_html: '<p>Second plan</p>', updated_at })
    })
    await step('the open page says "Second plan" without being opened again', async () => {
      await screen.findByText('Second plan', undefined, { timeout: 8000 })
      expect(screen.queryByText('First plan')).toBeNull()
    })
  })

  scenario('An agent reads what went wrong', async ({ admin }, step) => {
    await step('a page "Reorder Plan" whose script fails', () => savePage(admin, '<script>throw new Error("The plan has no month")</script>', 'Draft'))
    await step('a person who may build opens it and it fails', async () => {
      const { session } = await open(admin)
      await session.assertText('This page has a mistake.').assertText('The plan has no month')
    })
    await step('the agent reads what went wrong with the page', () =>
      // What get_page answers an agent (server/test/pages.test.ts) is this answer.
      waitFor(async () => expect(await admin.get(`/api/pages/${PAGE}`)).toMatchObject({ problem: 'The plan has no month' }), { timeout: 5000 }))
  })

  scenario('A draft is not there for a viewer', async ({ admin, createUser }, step) => {
    await step('a draft page "Reorder Plan"', () =>
      savePage(admin, HELLO, 'Draft'))
    let session!: Opened['session']
    await step('a viewer who may not build Tables opens its address', async () => {
      await shopNotes(admin)
      ;({ session } = await open(await viewer(admin, createUser, { table: 'Shop Note' })))
    })
    await step('the viewer is told nothing is there', () => session.assertText('This page isn’t here').refuteText('What to reorder next month'))
  })

  scenario('An address with no page says nothing is there', async ({ admin }, step) => {
    let session!: Opened['session']
    await step('no page named "Reorder Plan"', async () => {
      expect((await admin.get<{ pages: unknown[] }>('/api/pages')).pages).toEqual([])
    })
    await step('the user opens the address a page of that name would have', async () => {
      ({ session } = await open(admin))
    })
    await step('the user is told nothing is there', () => session.assertText('This page isn’t here'))
  })

  /** The address of the group's own page, where its Tables are listed. */
  const groupHref = async (as: TestClient, group: string) => {
    const { pages } = await as.get<{ pages: { row_id: string; module: string | null }[] }>('/api/home_pages')
    return `/featherbase/admin/home/${encodeURIComponent(pages.find((page) => page.module === group)!.row_id)}`
  }

  scenario('A published page is listed in its group', async ({ admin, createUser }, step) => {
    let session!: Opened['session']
    await step('a published page "Reorder Plan" in the group "Reorder"', async () => {
      await reorderLines(admin)
      await savePage(admin, LIST)
    })
    await step('the user opens the group "Reorder"', async () => {
      const reader = await viewer(admin, createUser, { table: 'Reorder Line' })
      ;({ session } = await open(reader, await groupHref(reader, 'Reorder')))
    })
    await step('the user sees "Reorder Plan" among the group\'s pages', () =>
      // The link opens the page: its own heading, then its rows.
      session.within('[data-testid="home-card-pages"]', (card) => card.assertText('Pages').clickLink('Reorder Plan'))
        .within('h1', (heading) => heading.assertExactText('Reorder Plan')).assertText('Notebook A5'))
  })

  scenario('A builder sees the group\'s draft, marked', async ({ admin }, step) => {
    let session!: Opened['session']
    await step('a draft page "Reorder Plan" in the group "Reorder"', () =>
      savePage(admin, HELLO, 'Draft'))
    await step('the user, who may build Tables, opens the group "Reorder"', async () => {
      ({ session } = await open(admin, await groupHref(admin, 'Reorder')))
    })
    await step('the user sees "Reorder Plan" among the group\'s pages, marked as a draft', () =>
      session.within('[data-testid="home-card-pages"] li', (line) => line.assertText('Reorder Plan').assertText('Draft')))
  })
})
