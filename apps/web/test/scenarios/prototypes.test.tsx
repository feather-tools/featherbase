// The prototypes capability's scenarios (#2034): a prototype of a platform screen is a page of the Admin, inside its
// real frame, with a switch between the states a screen is agreed in, and it is held to the kit's parts.
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe } from 'vitest'
import { kitGaps, prototypeFaults } from 'server/src/prototype-check'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'prototypes')
const WAIT = { timeout: 8000 }
const frameOf = async () => (await screen.findByText('Store Visits', {}, WAIT)).closest('[data-prototype]') as HTMLElement
const choose = (frame: HTMLElement, state: string) =>
  userEvent.click(within(within(frame).getByRole('group', { name: 'State shown' })).getByRole('button', { name: state }))

describe('prototypes', () => {
  scenario('Open a prototype inside the Admin', async ({ admin }, step) => {
    let frame!: HTMLElement
    await step('a System Manager works in a local Featherbase')
    await step('they open the prototype "starter"', async () => {
      await renderApp('/featherbase/admin/prototype/starter', admin)
      frame = await frameOf()
    })
    await step("the prototype's screen is shown inside the Admin, beside its sidebar", () => {
      expect(within(frame).getByText('Lakeside')).toBeInTheDocument()
      expect(screen.getByText('Search or Command')).toBeInTheDocument()
    })
    await step('the page says it is a prototype on made-up data', () => {
      expect(frame).toHaveTextContent('Prototype · starter · made-up data, nothing is saved')
    })
  }, 30_000)

  scenario('A prototype nobody wrote', async ({ admin }, step) => {
    await step('a System Manager works in a local Featherbase')
    await step('they open the prototype "no-such-prototype"', () => renderApp('/featherbase/admin/prototype/no-such-prototype', admin))
    await step('the page says there is no prototype of that name', async () => {
      expect(await screen.findByText('No prototype named no-such-prototype', {}, WAIT)).toBeInTheDocument()
    })
    await step('it names the prototypes there are', () => {
      expect(screen.getByText(/This checkout has: .*starter/)).toBeInTheDocument()
    })
  }, 30_000)

  scenario('Switch the state shown', async ({ admin }, step) => {
    let frame!: HTMLElement
    await step('a System Manager has the prototype "starter" open with its made-up rows', async () => {
      await renderApp('/featherbase/admin/prototype/starter', admin)
      frame = await frameOf()
      expect(within(frame).getByText('Lakeside')).toBeInTheDocument()
    })
    await step('they choose the state "Empty"', () => choose(frame, 'Empty'))
    await step('the screen shows its empty state instead of the rows', async () => {
      expect(await within(frame).findByText('No visits planned')).toBeInTheDocument()
      expect(within(frame).queryByText('Lakeside')).toBeNull()
      expect(frame).toHaveAttribute('data-prototype-state', 'empty')
      expect(window.location.search).toContain('state=empty')
    })
    await step('they choose the state "No Access"', () => choose(frame, 'No Access'))
    await step("the screen says they can't open it", () => {
      expect(within(frame).getByText('You can’t open this')).toBeInTheDocument()
    })
  }, 30_000)

  scenario('A control drawn by hand is refused', async ({}, step) => {
    let faults: string[] = []
    const source = "import { Card } from '@featherbase/ui-kit'\nexport default () => <Card><button type=\"button\">Plan</button></Card>\n"
    await step('a prototype that draws a button of its own')
    await step('the prototype is checked', () => { faults = prototypeFaults(source) })
    await step("the check names the button and the kit's part to use in its place", () => {
      expect(faults).toHaveLength(1)
      expect(faults[0]).toMatch(/<button/)
      expect(faults[0]).toMatch(/Button/)
    })
  })

  scenario('A part the kit lacks is listed', async ({}, step) => {
    const source = "import { FieldGrid, NotInKit } from '@featherbase/ui-kit'\nexport default () => <NotInKit part=\"Route for the day\"><FieldGrid fields={[]} /></NotInKit>\n"
    await step('a prototype with a part marked as not in the kit, "Route for the day"')
    await step('the prototype is checked')
    await step('the check passes', () => { expect(prototypeFaults(source)).toEqual([]) })
    await step('"Route for the day" is listed as not in the kit yet', () => { expect(kitGaps(source)).toEqual(['Route for the day']) })
  })
})
