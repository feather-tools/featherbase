// SearchableList from the kit: a search over the whole list it was given.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test } from 'vitest'
import { SearchableList } from '@featherbase/ui-kit'

test('searchable collections match the complete supplied list and can clear no-results', async () => {
  function Example() {
    const [query, setQuery] = useState('')
    return <SearchableList label="Search sources" placeholder="Search" items={['South studio', 'North workshop']} query={query} onQueryChange={setQuery} getSearchText={(row) => row}>
      {(rows) => <ul>{rows.map((row) => <li key={row}>{row}</li>)}</ul>}
    </SearchableList>
  }
  const user = userEvent.setup()
  render(<Example />)
  expect(screen.getByRole('searchbox', { name: 'Search sources' })).toHaveAttribute('placeholder', 'Search')
  await user.type(screen.getByRole('searchbox', { name: 'Search sources' }), ' NORTH ')
  expect(screen.getByText('North workshop')).toBeInTheDocument()
  expect(screen.queryByText('South studio')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('1 of 2')
  await user.type(screen.getByRole('searchbox', { name: 'Search sources' }), 'missing')
  expect(screen.getByRole('status')).toHaveTextContent('0 of 2')
  await user.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(screen.getByText('South studio')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('2 of 2')
})
