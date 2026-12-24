// #1345: the shared Person Label (@featherbase/ui-kit) and the words it reads
// (shared/person-label.ts, tested in packages/shared). People who share a name are told apart everywhere alike.
// Made-up people.
import { render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { rowHref } from 'shared'
import { PersonLabel } from '@featherbase/ui-kit'

const ID = 'psn_madeupmadeupmadeupaa'

describe('PersonLabel', () => {
  test("is a link to the Person with who they are under the name; their other codes in a +1 chip, each a link where one is given", () => {
    render(<PersonLabel rowId={ID} name="Arun Prakash" label={{ code: 'TN-10002', role: 'Cashier', place: 'Hill Road',
      more_codes: [{ code: 'TN-10001', table: 'Employee', row_id: 'TN-10001' }, { code: 'TN-10000' }] }} />)
    expect(screen.getAllByRole('link')[0]).toHaveAttribute('href', rowHref('Person', ID))
    expect(screen.getByTestId('person-meta')).toHaveTextContent('TN-10002 · Cashier at Hill Road')
    const chip = screen.getByTestId('person-more-codes')
    expect(chip).toHaveTextContent('+2 codes')
    const listed = within(chip).getAllByRole('listitem')
    expect(within(listed[0]!).getByRole('link')).toHaveAttribute('href', rowHref('Employee', 'TN-10001'))
    expect(within(listed[1]!).queryByRole('link')).toBeNull()
    expect(listed[1]).toHaveTextContent('TN-10000')
  })

  test('inside a row that is itself the link, it draws no link of its own and its codes are the chip\'s title', () => {
    render(<PersonLabel rowId={ID} name="Arun Prakash" inLink label={{ code: 'TN-10002', more_codes: [{ code: 'TN-10001' }] }} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('+1 code')).toHaveAttribute('title', 'TN-10001')
    expect(within(screen.getByTestId('person-more-codes')).queryByRole('list')).toBeNull()
  })

  test('inline, each part is marked so a narrow cell drops the role first, then the place, never the code', () => {
    render(<PersonLabel rowId={ID} name="Arun Prakash" layout="inline" label={{ code: 'TN-10002', role: 'Cashier', place: 'Hill Road' }} />)
    const parts = [...screen.getByTestId('person-meta').querySelectorAll('[data-part]')]
    expect(parts.map((p) => [p.getAttribute('data-part'), p.className.includes('hidden')])).toEqual([['code', false], ['role', true], ['place', true]])
    // With the role dropped the place is still set off from the code; the words read the same.
    expect(screen.getByTestId('person-label')).toHaveTextContent('Arun Prakash · TN-10002 · Cashier at Hill Road')
    expect(parts[2]!.className).toContain('before:content')
  })

  test('someone the viewer may not open reads as plain words', () => {
    render(<PersonLabel rowId={ID} name="Arun Prakash" canOpen={false} label={{ code: 'TN-10002' }} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Arun Prakash')).toBeInTheDocument()
  })

  test('with nothing known it shows the name alone', () => {
    render(<PersonLabel rowId={ID} name="Arun Prakash" />)
    expect(screen.queryByTestId('person-meta')).toBeNull()
  })
})
