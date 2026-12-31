// A manager's morning with one ticket (#1954). Leela can use the Admin, and works on tickets in Tickets. However she comes to
// the ticket, it opens there; the Admin's form is there when she asks for it. Only a real browser has what this is about: its
// history, a reload, a second tab, and one page handing over to another.
//
// why raw: Back, Forward, a reload, a second tab and what the address bar says have no word in the Session.
//
// Which link leads where, who is sent on and what stays is tested in apps/web/test/scenarios/own-app-page.test.tsx.
import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import tickets from '../../../example-apps/tickets/featherbase.json' with { type: 'json' }
import { ADMIN, ensureApp, ensurePerson, expect, tour, type Person } from './tour'

const LEELA: Person = { user: 'leela@tickets.example', password: 'tour-leela-pw', fullName: 'Leela Das' }
const TITLE = 'The freezer alarm rings all night', ACCESS = 'Access to the gate camera'

tour('Leela follows a ticket from wherever she finds it', async ({ story, request, context }) => {
  await ensureApp(request, 'tickets')
  await ensurePerson(request, { ...LEELA, roles: ['System Manager', 'Tickets Support'] })
  const { token } = await (await request.post('/api/login', { data: { usr: ADMIN.user, pwd: ADMIN.password } })).json() as { token: string }
  const raise = async (title: string, kind: string, details: Record<string, string>) => {
    const made = await request.post('/api/app_actions/tickets/create', {
      headers: { Authorization: `Bearer ${token}`, 'X-Featherbase-App-Version': `tickets@${tickets.version}` },
      data: { idempotencyKey: randomUUID(), payload: { title, original: title, kind, details } },
    })
    expect(made.ok(), await made.text()).toBe(true)
    return ((await made.json()) as { result: { ticket: { row_id: string } } }).result.ticket.row_id
  }
  const ticket = await raise(TITLE, 'freshness', { complaint: TITLE })
  const access = await raise(ACCESS, 'access', { email: 'gate@tickets.example', scope: 'The gate camera' })
  const page = `/tickets/?ticket=${ticket}`, inTheAdmin = `/featherbase/admin/table/tickets.ticket/row/${ticket}`

  const s = await story(LEELA)
  const inTickets = async (tab: Page = s.page) => {
    await expect(tab).toHaveURL(page)
    await expect(tab.locator('.ticket-header h2')).toHaveText(TITLE)
  }
  const inAdmin = async (tab: Page = s.page) => {
    await expect(tab.getByTestId('form-view').getByRole('heading', { level: 1 })).toContainText(TITLE)
    await expect(tab).toHaveURL(new RegExp(`${inTheAdmin}(\\?path=.*)?$`))
  }

  await s.chapter('Somebody sends her its Admin address', 25_000, async () => {
    await s.step('Pasted, it opens the ticket in Tickets, and the form never shows', async () => {
      await s.page.goto('/featherbase/starred')
      const drawn: string[] = []
      s.page.on('framenavigated', () => void s.page.getByTestId('form-view').count().then((n) => { if (n) drawn.push(s.page.url()) }, () => {}))
      await s.page.goto(inTheAdmin, { waitUntil: 'commit' })
      await inTickets()
      expect(drawn).toEqual([])
    })
    await s.step('Back is where she was before', async () => {
      await s.page.goBack()
      await expect(s.page).toHaveURL('/featherbase/starred')
      await s.page.goForward()
      await inTickets()
    })
  })

  await s.chapter('She asks for the Admin', 30_000, async () => {
    await s.step('Open in Featherbase leads to the form, and a reload keeps her there', async () => {
      await s.page.getByRole('link', { name: 'Open in Featherbase' }).click()
      await inAdmin()
      await s.page.reload()
      await inAdmin()
    })
    await s.step('Back is the ticket, and Forward the form', async () => {
      await s.page.goBack()
      await inTickets()
      await s.page.goForward()
      await inAdmin()
    })
    await s.step("In the Admin's own list, a click stays in the Admin, in a new tab too", async () => {
      await s.page.goto('/featherbase/admin/table/tickets.ticket')
      const row = s.page.getByTestId('list-rows').getByRole('link', { name: TITLE }).first()
      for (const how of [{ modifiers: ['ControlOrMeta' as const] }, { button: 'middle' as const }]) {
        const [tab] = await Promise.all([context.waitForEvent('page'), row.click(how)])
        await inAdmin(tab)
        await tab.close()
      }
      await row.click()
      await expect(s.page.getByText(TITLE).first()).toBeVisible()
      await expect(s.page).toHaveURL(/\/featherbase\/admin\//)
    })
  })

  await s.chapter('She follows a link with a wrong number', 20_000, async () => {
    const wrong = 'FT-99999'
    const noTicket = async () => {
      await expect(s.page.locator('.ticket-header')).toHaveCount(0)
      await expect(s.page.getByTestId('comment-input')).toHaveCount(0)
    }
    await s.step('The Admin says it has no such ticket, and she stays there', async () => {
      await s.page.goto(inTheAdmin.replace(ticket, wrong))
      await expect(s.page.getByText(`No Ticket has the ID “${wrong}”`)).toBeVisible()
      await expect(s.page).toHaveURL(inTheAdmin.replace(ticket, wrong))
    })
    await s.step("Tickets says it isn't here, beside a queue that has another", async () => {
      await s.page.goto(`/tickets/?ticket=${wrong}`)
      await expect(s.page.getByRole('heading', { name: "This Ticket Isn't Here" })).toBeVisible()
      await expect(s.page.locator('.ticket-list')).toContainText(TITLE)
      await noTicket()
      await expect(s.page).toHaveURL(`/tickets/?ticket=${wrong}`)
      await s.page.reload()
      await expect(s.page.getByRole('heading', { name: "This Ticket Isn't Here" })).toBeVisible()
      await noTicket()
    })
    await s.step('She goes back to the list', async () => {
      // The tours share one site, so the list may begin with another tour's ticket.
      const first = await s.page.locator('.ticket-list .ticket-title').first().innerText()
      await s.page.getByRole('button', { name: 'Back To The List' }).click()
      await expect(s.page.locator('.ticket-header h2')).toHaveText(first)
    })
  })

  await s.chapter('She steps back and forward between lists', 40_000, async () => {
    const wrong = 'FT-99999'
    /** The app's own row, not the recent place of the same name. */
    const list = (name: string) => s.page.locator('featherbase-sidebar a:not([data-testid^="sidebar-"])', { hasText: name })
    /** The page rests on this address and this ticket (null: none): it is looked at again once any later change has come. */
    const restsOn = async (address: string, title: string | null) => {
      const look = async () => {
        await expect(s.page).toHaveURL(address)
        await (title ? expect(s.page.locator('.ticket-header h2')).toHaveText(title) : expect(s.page.locator('.ticket-header')).toHaveCount(0))
      }
      await look()
      await s.page.waitForTimeout(900)
      await look()
    }
    for (const [named, title] of [[ticket, TITLE], [access, ACCESS], [wrong, null]] as const) {
      const linked = `/tickets/?ticket=${named}#view=all`
      await s.step(`From ${title ?? 'a wrong number'} to a list with nothing in it, and Back`, async () => {
        await s.page.goto('/featherbase/starred')
        await s.page.goto(linked)
        await restsOn(linked, title)
        await list('My Requests').click()
        await restsOn('/tickets/#view=mine', null)
        await s.page.goBack()
        await restsOn(linked, title)
      })
      await s.step('Forward is the empty list, and Back the ticket again', async () => {
        await s.page.goForward()
        await restsOn('/tickets/#view=mine', null)
        await s.page.goBack()
        await restsOn(linked, title)
      })
    }
    await s.step('The same with a list that has another ticket in it', async () => {
      for (const [named, title] of [[ticket, TITLE], [wrong, null]] as const) {
        const linked = `/tickets/?ticket=${named}#view=all`, others = `/tickets/?ticket=${access}#view=all&type=access`
        await s.page.goto('/featherbase/starred')
        await s.page.goto(linked)
        await restsOn(linked, title)
        await list('Access Request').click()
        await restsOn(others, ACCESS)
        await s.page.goBack()
        await restsOn(linked, title)
        await s.page.goForward()
        await restsOn(others, ACCESS)
      }
    })
    await s.step('A link to a ticket the list beside it leaves out keeps it, Back too', async () => {
      const linked = `/tickets/?ticket=${ticket}#view=all&type=access`
      await s.page.goto('/featherbase/starred')
      await s.page.goto(linked)
      await restsOn(linked, TITLE)
      await list('Access Request').click() // the chosen type's own row clears it
      await restsOn(`/tickets/?ticket=${ticket}#view=all`, TITLE)
      await s.page.goBack()
      await restsOn(linked, TITLE)
    })
  })

  await s.chapter('She comes back to it', 25_000, async () => {
    await s.step('By search, from the Admin', async () => {
      await s.page.goto('/featherbase/admin')
      await s.page.getByTestId('command-field').click()
      await s.page.getByTestId('awesomebar').getByRole('textbox').or(s.page.getByTestId('awesomebar').getByRole('combobox')).fill('freezer alarm')
      await s.page.getByTestId('awesomebar-doc').filter({ hasText: TITLE }).first().click()
      await inTickets()
    })
    await s.step('From her stars and what she opened lately', async () => {
      await s.page.locator('.ticket-header').getByRole('button', { name: `Star: ${TITLE}` }).click()
      await expect(s.page.locator('.ticket-header').getByRole('button', { name: `Star: ${TITLE}` })).toHaveAttribute('aria-pressed', 'true')
      await s.page.goto('/featherbase/starred')
      await expect(s.page.getByTestId('sidebar-recent').filter({ hasText: TITLE })).toHaveAttribute('href', page)
      await s.page.getByTestId('starred-page').getByRole('link', { name: TITLE }).click()
      await inTickets()
    })
  })
})
