// #1842: a new record's tick box shows what will be saved: a column that starts as on is ticked before anyone touches it.
import { configure, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { sql } from 'server/src/db'
import { configureMicrosoft } from 'server/test/microsoft-mock'
import { test, expect, renderApp } from './pg-test'

configure({ asyncUtilTimeout: 10_000 })

const NEW = '/featherbase/admin/table/person/new'
const savedEnabled = async (email: string) => {
  await userEvent.click(screen.getByTestId('form-save'))
  let rows: Record<string, unknown>[] = []
  await waitFor(async () => {
    rows = await sql`select enabled from person where email = ${email}`
    expect(rows).toHaveLength(1)
  })
  return rows[0]!.enabled
}

test('Enabled is ticked from the start, and left alone the person is saved as enabled', async ({ admin }) => {
  await renderApp(NEW, admin)
  expect(await screen.findByLabelText('Enabled')).toBeChecked()
  // Nothing was typed: there is nothing to save yet.
  expect(screen.getByTestId('form-save')).toBeDisabled()
  expect(screen.getByTestId('form-status')).toHaveTextContent('New document')
  await userEvent.type(screen.getByLabelText('Email'), 'left.alone@example.com')
  expect(await savedEnabled('left.alone@example.com')).toBe(true)
})

test('unticked, the person is saved as not enabled, and the first sign-in offer says it waits for that', async ({ admin }) => {
  await configureMicrosoft({ client_id: 'b1e2c3d4-0000-4000-8000-00000000c1d0', allowed_email_domains: 'lakeside.example' })
  await renderApp(NEW, admin)
  await userEvent.type(await screen.findByLabelText('Email'), 'off@lakeside.example')
  expect(await screen.findByTestId('first-sign-in-offer')).toHaveTextContent('as off@lakeside.example opens this account. After')
  const enabled = screen.getByLabelText('Enabled')
  await userEvent.click(enabled)
  expect(enabled).not.toBeChecked()
  expect(screen.getByTestId('first-sign-in-offer')).toHaveTextContent('as off@lakeside.example opens this account once it is enabled. After')
  expect(await savedEnabled('off@lakeside.example')).toBe(false)
})
