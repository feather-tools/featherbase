// A field with an icon or a button over it leaves room for it, in an app as in the Admin. An app's page has two
// stylesheets, the platform's and then the app's own (ADR 0030 §4), and the app's holds only the classes the app writes
// itself. A field that carries both `px-3` and `pl-10` gets the app's `px-3` last, so the icon lies on the words.
import { cleanup, render, screen } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { ColumnControl, PasswordInput, PersonPicker, PlatformProvider, SearchInput, Select, TextInput, type PlatformCalls } from '@featherbase/ui-kit'

const STEPS = [2, 3, 8, 9, 10, 12, 14]
const PLATFORM = STEPS.map((n) => `.px-${n}{padding-left:${n * 4}px;padding-right:${n * 4}px}`).join('')
  + STEPS.map((n) => `.pl-${n}{padding-left:${n * 4}px} .pr-${n}{padding-right:${n * 4}px}`).join('')
const APP = '.px-2{padding-left:8px;padding-right:8px} .px-3{padding-left:12px;padding-right:12px}'

const sheets = document.createElement('div')
beforeAll(() => {
  sheets.innerHTML = `<style>${PLATFORM}</style><style>${APP}</style>`
  document.head.append(...sheets.children)
})
afterAll(() => { document.head.querySelectorAll('style').forEach((s) => s.remove()) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const room = (field: HTMLElement) => { const s = getComputedStyle(field); return [s.paddingLeft, s.paddingRight] }

test('a plain field has the same room on both sides', () => {
  render(<TextInput aria-label="Title" />)
  expect(room(screen.getByLabelText('Title'))).toEqual(['12px', '12px'])
})

test('a search box keeps the room for its magnifier', () => {
  render(<SearchInput aria-label="Search people" />)
  expect(room(screen.getByLabelText('Search people'))).toEqual(['40px', '12px'])
})

test('a password box keeps the room for its show button', () => {
  render(<PasswordInput aria-label="Password" id="pw" />)
  expect(room(document.getElementById('pw')!)).toEqual(['12px', '48px'])
})

test('a dropdown keeps the room for its arrow, on its own and as a Choice column', () => {
  render(<Select aria-label="Severity"><option>High</option></Select>)
  expect(room(screen.getByLabelText('Severity'))).toEqual(['12px', '36px'])
  render(<ColumnControl table="planner.site" column={{ column_name: 'size', label: 'Size', column_type: 'Choice', choices: 'Small\nLarge' }} value="Small"
    onChange={() => {}} inputProps={{ 'aria-label': 'Size' }} />)
  expect(room(screen.getByLabelText('Size'))).toEqual(['12px', '36px'])
})

test('a picker keeps the room for its arrow, and for its buttons once someone is picked', () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ tables: [] }))
  const calls = { get: async () => ({ columns: [], people: [] }), post: async () => ({ names: {} }) } as unknown as PlatformCalls
  const picker = (label: string, value: string | null) => (
    <PlatformProvider calls={calls}><PersonPicker label={label} value={value} valueLabel="Asha Rao" onChange={() => {}} ends={<button type="button">Clear</button>} /></PlatformProvider>
  )
  render(picker('Owner', null))
  expect(room(screen.getByPlaceholderText('Name or email'))).toEqual(['12px', '32px'])
  render(picker('Helper', 'psn_aaaaaaaaaaaaaaaaaaaa'))
  expect(room(screen.getByDisplayValue('Asha Rao'))).toEqual(['12px', '56px'])
})
