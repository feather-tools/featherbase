// #1828: a person added with an address Microsoft or Google sign-in allows is offered that first sign-in, already on,
// in plain words; the record of someone added earlier says when it is missing, with one button.
import { configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { sql } from 'server/src/db'
import { makePerson } from 'server/test/fixtures'
import { configureGoogle } from 'server/test/identity-fixtures'
import { configureMicrosoft } from 'server/test/microsoft-mock'
import { rowHref } from 'shared'
import { test, expect, renderApp } from './pg-test'

configure({ asyncUtilTimeout: 10_000 })

const NEW = '/featherbase/admin/table/person/new'
const microsoftFor = (allowed_email_domains: string) =>
  configureMicrosoft({ client_id: 'b1e2c3d4-0000-4000-8000-00000000c1d0', allowed_email_domains })
const saved = async (email: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  let row: Record<string, unknown> | undefined
  await waitFor(async () => {
    ;[row] = await sql`select expects_google_sign_in as google, expects_microsoft_sign_in as microsoft from person where email = ${email} and enabled`
    expect(row).toBeDefined()
  })
  return row
}

test('an address Microsoft sign-in allows is offered it, already on, and saved so', async ({ admin }) => {
  await microsoftFor('lakeside.example')
  await renderApp(NEW, admin)
  const email = await screen.findByLabelText('Email')
  // Nothing is said before there is an address to say it of, nor of the switches behind it.
  expect(screen.queryByTestId('first-sign-in-offer')).not.toBeInTheDocument()
  expect(screen.getByTestId('form-fields')).not.toHaveTextContent(/Expects (Google|Microsoft) sign-in/)
  await userEvent.type(email, 'meera@Lakeside.example')
  const offer = await screen.findByTestId('first-sign-in-offer')
  const box = within(offer).getByRole('checkbox', { name: 'Let them sign in with Microsoft' })
  expect(box).toBeChecked()
  expect(box).toHaveAccessibleDescription('Their first Microsoft sign-in as meera@Lakeside.example opens this account. After that, no other Microsoft account can.')
  expect(within(offer).getAllByRole('checkbox')).toHaveLength(1)
  expect(await saved('meera@Lakeside.example')).toEqual({ google: false, microsoft: true })
})

test('turned off, the person is added without it', async ({ admin }) => {
  await microsoftFor('lakeside.example')
  await renderApp(NEW, admin)
  await userEvent.type(await screen.findByLabelText('Email'), 'arun@lakeside.example')
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Let them sign in with Microsoft' }))
  expect(await saved('arun@lakeside.example')).toEqual({ google: false, microsoft: false })
})

test('an address changed to another domain is offered what that domain allows, and nothing where none does', async ({ admin }) => {
  await microsoftFor('lakeside.example')
  await configureGoogle({ client_id: 'client-1', enabled: true, allowed_email_domains: 'riverbend.example' })
  await renderApp(NEW, admin)
  const email = await screen.findByLabelText('Email')
  await userEvent.type(email, 'ravi@lakeside.example')
  await screen.findByRole('checkbox', { name: 'Let them sign in with Microsoft' })
  await userEvent.clear(email)
  await userEvent.type(email, 'ravi@riverbend.example')
  expect(await screen.findByRole('checkbox', { name: 'Let them sign in with Google' })).toBeChecked()
  expect(screen.queryByRole('checkbox', { name: 'Let them sign in with Microsoft' })).not.toBeInTheDocument()
  await userEvent.clear(email)
  await userEvent.type(email, 'ravi@elsewhere.example')
  expect(screen.queryByTestId('first-sign-in-offer')).not.toBeInTheDocument()
  expect(await saved('ravi@elsewhere.example')).toEqual({ google: false, microsoft: false })
})

test('a method that is off is not offered', async ({ admin }) => {
  await microsoftFor('lakeside.example')
  await configureMicrosoft({ enabled: false })
  await renderApp(NEW, admin)
  await userEvent.type(await screen.findByLabelText('Email'), 'devi@lakeside.example')
  expect(screen.queryByTestId('first-sign-in-offer')).not.toBeInTheDocument()
  expect(await saved('devi@lakeside.example')).toEqual({ google: false, microsoft: false })
})

test('the record of someone never signed in says it is not set up, and one press sets it up', async ({ admin }) => {
  await microsoftFor('lakeside.example')
  const kavi = await makePerson({ email: 'kavi@lakeside.example', full_name: 'Kavi Raman' })
  await renderApp(rowHref('Person', kavi), admin)
  const note = await screen.findByTestId('first-sign-in-missing')
  expect(note).toHaveTextContent('They have never signed in, and their first Microsoft sign-in is not set up. Until it is, Microsoft sign-in refuses kavi@lakeside.example.')
  await userEvent.click(within(note).getByRole('button', { name: 'Set Up First Sign-In' }))
  expect(await screen.findByTestId('user-method-expected-microsoft')).toHaveTextContent('Expected as kavi@lakeside.example')
  expect(screen.queryByTestId('first-sign-in-missing')).not.toBeInTheDocument()
  expect(await sql`select expects_google_sign_in as google, expects_microsoft_sign_in as microsoft from person where row_id = ${kavi}`)
    .toEqual([{ google: false, microsoft: true }])
})

test('the record says nothing where no method allows the address', async ({ admin }) => {
  await microsoftFor('lakeside.example')
  const uma = await makePerson({ email: 'uma@elsewhere.example' })
  await renderApp(rowHref('Person', uma), admin)
  await screen.findByTestId('sign-in-line-microsoft')
  expect(screen.queryByTestId('first-sign-in-missing')).not.toBeInTheDocument()
})
