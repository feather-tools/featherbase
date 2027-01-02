// ContentTabs and Breadcrumbs from the kit: sections of one page that keep what was typed, and the trail above them.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test } from 'vitest'
import { Breadcrumbs, ContentTabs, TextInput } from '@featherbase/ui-kit'

test('content tabs retain drafts and expose keyboard navigation and the current breadcrumb', async () => {
  function Example() {
    const [tab, setTab] = useState('edit')
    return <><Breadcrumbs items={[{ label: 'Catalog', href: '/catalog?search=North' }, { label: 'Mapping' }]} />
      <ContentTabs label="Example sections" value={tab} onChange={setTab} tabs={[
        { id: 'edit', label: 'Mapping', content: <TextInput aria-label="Destination column" /> },
        { id: 'preview', label: 'Preview', content: <p>Preview rows</p> },
        { id: 'help', label: 'Help', content: <p>Reuse locations</p> },
      ]} /></>
  }
  const user = userEvent.setup()
  render(<Example />)
  expect(screen.getByRole('link', { name: 'Catalog' })).toHaveAttribute('href', '/catalog?search=North')
  expect(screen.getByText('Mapping', { selector: '[aria-current="page"]' })).toBeInTheDocument()
  await user.type(screen.getByRole('textbox', { name: 'Destination column' }), 'customer_code')
  await user.click(screen.getByRole('tab', { name: 'Mapping' }))
  await user.keyboard('{ArrowLeft}')
  expect(screen.getByRole('tab', { name: 'Help' })).toHaveFocus()
  expect(screen.queryByRole('textbox', { name: 'Destination column' })).not.toBeInTheDocument()
  await user.keyboard('{Home}')
  expect(screen.getByRole('textbox', { name: 'Destination column' })).toHaveValue('customer_code')
  await user.keyboard('{End}{ArrowLeft}')
  expect(screen.getByRole('tab', { name: 'Preview' })).toHaveFocus()
})
