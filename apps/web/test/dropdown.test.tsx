// #1799: a choice opens the kit's own list, over a real <select> that forms, labels and validation still use.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { ColumnControl, Field, Select } from '@featherbase/ui-kit'

const CITIES = ['Alappuzha', 'Kannur', 'Kochi', 'Kollam', 'Kottayam', 'Munnar', 'Palakkad', 'Thrissur', 'Varkala', 'Wayanad']

function Form({ choices, start, onKey, onSend }: { choices: string[]; start: string; onKey?: () => void; onSend?: (v: unknown) => void }) {
  const [value, setValue] = useState(start)
  return (
    <form onKeyDown={onKey} onSubmit={(e) => { e.preventDefault(); onSend?.(new FormData(e.currentTarget).get('city')) }}>
      <Field label="City">
        <Select name="city" value={value} onChange={(e) => setValue(e.target.value)}>
          {choices.map((c) => <option key={c}>{c}</option>)}
        </Select>
      </Field>
      <button>Send</button>
    </form>
  )
}
const field = () => screen.getByRole('combobox', { name: 'City' })
const list = () => screen.getByRole('listbox', { name: 'City' })
const offered = () => within(list()).getAllByRole('option').map((o) => o.textContent)

describe('a long list', () => {
  test('is searched by the words shown, and Enter picks what is left', async () => {
    const sent = vi.fn()
    render(<Form choices={CITIES} start="Kochi" onSend={sent} />)
    await userEvent.click(field())
    expect(within(list()).getByRole('option', { selected: true })).toHaveTextContent('Kochi')
    await userEvent.keyboard('mun')
    expect(offered()).toEqual(['Munnar'])
    await userEvent.keyboard('{Enter}')
    expect(field()).toHaveValue('Munnar')
    expect(field()).toHaveFocus()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(sent).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(sent).toHaveBeenCalledWith('Munnar')
  })
  test('says so when nothing matches, and Enter then picks nothing', async () => {
    render(<Form choices={CITIES} start="Kochi" />)
    await userEvent.click(field())
    await userEvent.keyboard('zzz{Enter}')
    expect(screen.getByText('Nothing matches “zzz”')).toBeInTheDocument()
    expect(field()).toHaveValue('Kochi')
  })
  test('typing on the closed field opens it already searching', async () => {
    render(<Form choices={CITIES} start="Kochi" />)
    await userEvent.tab()
    await userEvent.keyboard('ko')
    expect(offered()).toEqual(['Kochi', 'Kollam', 'Kottayam'])
  })
})

describe('a short list', () => {
  test('has no search; the arrows and Enter pick', async () => {
    render(<Form choices={['Open', 'Done']} start="Open" />)
    await userEvent.tab()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.queryByRole('searchbox')).toBeNull()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(field()).toHaveValue('Done')
  })
  test('a word typed quickly finds the choice that starts with it, spaces too', async () => {
    render(<Form choices={['None', 'Text', 'Long list', 'Long text', 'Link']} start="Text" />)
    await userEvent.tab()
    await userEvent.keyboard('long t{Enter}')
    expect(field()).toHaveValue('Long text')
  })
  test('the same letter again goes to the next choice with it', async () => {
    render(<Form choices={['None', 'Long list', 'Long text', 'Link']} start="None" />)
    await userEvent.tab()
    await userEvent.keyboard('ll{Enter}')
    expect(field()).toHaveValue('Long text')
  })
  test('on Windows and Linux Enter and F4 open it, as they open the browser’s; on a Mac Enter still sends the form', async () => {
    const system = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32')
    try {
      render(<Form choices={['Open', 'Done']} start="Open" />)
      await userEvent.tab()
      for (const key of ['{Enter}', '{F4}']) {
        await userEvent.keyboard(key)
        expect(list()).toBeInTheDocument()
        await userEvent.keyboard('{Escape}')
      }
      system.mockReturnValue('MacIntel')
      await userEvent.keyboard('{Enter}')
      expect(screen.queryByRole('listbox')).toBeNull()
    } finally { system.mockRestore() }
  })
})

describe('leaving', () => {
  test('Escape closes only the list, changes nothing, and goes back to the field', async () => {
    const outside = vi.fn()
    render(<Form choices={CITIES} start="Kochi" onKey={outside} />)
    await userEvent.click(field())
    await userEvent.keyboard('{ArrowDown}{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(field()).toHaveValue('Kochi')
    expect(field()).toHaveFocus()
    expect(outside).not.toHaveBeenCalled()
  })
  test('Escape leaves a dialog around the field open, even one that listens before the page', async () => {
    const dialog = vi.fn()
    document.addEventListener('keydown', dialog, true)
    try {
      render(<Form choices={CITIES} start="Kochi" />)
      await userEvent.click(field())
      await userEvent.keyboard('{Escape}')
      expect(screen.queryByRole('listbox')).toBeNull()
      expect(dialog).not.toHaveBeenCalled()
    } finally { document.removeEventListener('keydown', dialog, true) }
  })
  test('a press elsewhere, or on the field again, closes it', async () => {
    render(<Form choices={CITIES} start="Kochi" />)
    await userEvent.click(field())
    await userEvent.click(field())
    expect(screen.queryByRole('listbox')).toBeNull()
    await userEvent.click(field())
    await userEvent.click(document.body)
    expect(screen.queryByRole('listbox')).toBeNull()
  })
  test('Tab moves on to the next control', async () => {
    render(<Form choices={CITIES} start="Kochi" />)
    await userEvent.click(field())
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Send' })).toHaveFocus()
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

test('groups have headings, an empty choice reads None, and a switched-off one cannot be picked', async () => {
  const changed = vi.fn()
  render(
    <Select aria-label="City" defaultValue="Kochi" onChange={changed}>
      <option value="" />
      <optgroup label="Coast"><option>Kochi</option></optgroup>
      <optgroup label="Hills"><option disabled>Munnar</option></optgroup>
    </Select>,
  )
  await userEvent.click(field())
  expect(offered()).toEqual(['None', 'Kochi', 'Munnar'])
  expect(within(list()).getByRole('group', { name: 'Hills' })).toHaveTextContent('Munnar')
  await userEvent.click(within(list()).getByRole('option', { name: 'Munnar' }))
  expect(changed).not.toHaveBeenCalled()
  await userEvent.click(within(list()).getByRole('option', { name: 'None' }))
  expect(field()).toHaveValue('')
})

test('a status shows the colour its chip has elsewhere, and a plain word none', async () => {
  render(<ColumnControl table="Task" column={{ column_name: 'state', column_type: 'Choice', choices: 'Open\nDraft\nPurple' }}
    value="Open" onChange={() => {}} inputProps={{ 'aria-label': 'City' }} />)
  await userEvent.click(field())
  const dots = within(list()).getAllByRole('option').map((o) => o.querySelector('[data-choice-dot]')?.getAttribute('data-choice-dot') ?? '')
  expect(dots).toEqual(['', 'green', 'amber', ''])
})

test('a finger gets the device’s own list, and a switched-off field opens nothing', () => {
  const { rerender } = render(<Select aria-label="City"><option>Kochi</option></Select>)
  fireEvent.pointerDown(field(), { pointerType: 'touch' })
  expect(fireEvent.mouseDown(field())).toBe(true) // not prevented: the browser opens its own
  expect(screen.queryByRole('listbox')).toBeNull()
  rerender(<Select aria-label="City" disabled><option>Kochi</option></Select>)
  fireEvent.pointerDown(field(), { pointerType: 'mouse' })
  fireEvent.mouseDown(field())
  expect(screen.queryByRole('listbox')).toBeNull()
})

test('no screen draws a <select> of its own: Select and Dropdown are the only ones', () => {
  const root = join(__dirname, '../../..')
  const files = execFileSync('git', ['ls-files', 'apps/web/src', 'packages/ui-kit/src', 'test-apps'], { cwd: root, encoding: 'utf8' }).split('\n')
    .filter((f) => /\.(tsx|html)$/.test(f) && !f.endsWith('.stories.tsx') && existsSync(join(root, f)))
  expect(files).toContain('test-apps/repairs/src/main.tsx')
  // A closing tag: comments speak of a <select>, only markup closes one.
  const own = files.filter((f) => f !== 'packages/ui-kit/src/Dropdown.tsx' && readFileSync(join(root, f), 'utf8').includes('</select>'))
  expect(own).toEqual([])
})
