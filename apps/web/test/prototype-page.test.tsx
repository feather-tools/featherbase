// #2034: a prototype of a platform screen is a page of the Admin, inside its real frame: the sidebar, the top bar and
// the signed-in person are the site's own, and only the screen tried out is made up.
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { test, expect, renderApp } from './pg-test'

test('the starter prototype opens inside the Admin, says it is a prototype, and shows each state', async ({ admin }) => {
  await renderApp('/featherbase/admin/prototype/starter', admin)
  const frame = (await screen.findByText('Store Visits', {}, { timeout: 8000 })).closest('[data-prototype]') as HTMLElement
  expect(frame).toHaveAttribute('data-prototype', 'starter')
  expect(frame).toHaveTextContent('Prototype · starter · made-up data, nothing is saved')
  expect(screen.getByText('Search or Command')).toBeInTheDocument() // the Admin's own sidebar
  expect(within(frame).getByText('Lakeside')).toBeInTheDocument()

  const states = within(frame).getByRole('group', { name: 'State shown' })
  await userEvent.click(within(states).getByRole('button', { name: 'Empty' }))
  expect(await within(frame).findByText('No visits planned')).toBeInTheDocument()
  expect(frame).toHaveAttribute('data-prototype-state', 'empty')
  await userEvent.click(within(states).getByRole('button', { name: 'Failed' }))
  expect(within(frame).getByText('This could not be loaded')).toBeInTheDocument()
  await userEvent.click(within(states).getByRole('button', { name: 'No Access' }))
  expect(within(frame).getByText('You can’t open this')).toBeInTheDocument()
})

test('a prototype nobody wrote says so and names the ones there are', async ({ admin }) => {
  await renderApp('/featherbase/admin/prototype/no-such-prototype', admin)
  expect(await screen.findByText('No prototype named no-such-prototype', {}, { timeout: 8000 })).toBeInTheDocument()
  expect(screen.getByText(/This checkout has: .*starter/)).toBeInTheDocument()
})
