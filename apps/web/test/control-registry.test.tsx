// The one registry of column controls (#1988): every kind of column the server knows has its control in every place a
// column is drawn, and no field decides by a column's type itself. What each control draws is tested where it is used:
// kit-columns, core-forms, attach-field, list-filter-blank and table-list.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { COLUMN_TYPE_VALUES } from 'server/src/meta'
import { isWorkedOutColumn } from 'shared'
import { ColumnControl, columnControls, type EditControlProps } from '@featherbase/ui-kit'
import { formControls } from '../src/components/form-controls'

afterEach(cleanup)

/** They arrange a form and hold no value, so nothing is drawn for them. */
const LAYOUT = ['Section Break', 'Column Break']
// #2001: a Lookup or a Count has no control of its own: it is described, and drawn, as the column it shows.
const KINDS = COLUMN_TYPE_VALUES.filter((type) => !LAYOUT.includes(type) && !isWorkedOutColumn({ column_type: type }))

describe('every kind of column the server knows', () => {
  test.each(KINDS)('%s has its control in the Admin, in every place', (type) => {
    expect(formControls.has(type)).toBe(true)
    const kind = formControls.of(type)
    expect(kind.edit).toBeTypeOf('function')
    // Read-only is the form's own control, switched off, unless the kind has one of its own.
    expect(kind.readOnly ?? kind.edit).toBeTypeOf('function')
    expect(kind.cell).toBeTypeOf('function')
    expect(kind.filter).toBeTypeOf('function')
  })

  // #1670: the grid for a sub-table is the Admin's until an app's page can place it.
  test("has its control on an app's page too, but for a sub-table's grid", () => {
    expect(KINDS.filter((type) => !columnControls.has(type))).toEqual(['Sub-table'])
  })
})

test.each(['packages/ui-kit/src/ColumnField.tsx', 'apps/web/src/components/FieldControl.tsx'])('%s decides nothing by a column\'s type', (file) => {
  const code = readFileSync(join(__dirname, '../../..', file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')
  expect(code.match(/\bswitch\b|column_type\s*[!=]==?|[!=]==?\s*[\w.]*column_type|(?:includes|has)\([^)]*column_type/g)).toBeNull()
})

describe('a layer over the registry', () => {
  const Stars = ({ value, inputProps }: EditControlProps) => <output {...inputProps}>{'★'.repeat(Number(value))}</output>
  const mine = columnControls.extend({ Int: { edit: Stars }, Rating: { edit: Stars } })
  const draw = (type: string, controls = mine) =>
    render(<ColumnControl table="visits.visit" column={{ column_name: 'score', column_type: type }} value={3} onChange={() => {}} controls={controls} />)

  test('draws its own control for a kind, and keeps the rest of that kind and every other kind', () => {
    draw('Int')
    expect(screen.getByText('★★★')).toBeInTheDocument()
    expect(mine.of('Int').filter).toBe(columnControls.of('Int').filter)
    expect(mine.of('Date')).toBe(columnControls.of('Date'))
  })

  test('changes nothing for whoever uses the registry under it', () => {
    draw('Int', columnControls)
    expect(screen.getByRole('spinbutton')).toHaveValue(3)
    expect(columnControls.has('Rating')).toBe(false)
  })

  test('may add a kind, which is plain text wherever the layer says nothing', () => {
    draw('Rating')
    expect(screen.getByText('★★★')).toBeInTheDocument()
    expect(mine.of('Rating').cell).toBe(columnControls.of('Data').cell)
  })

  test('a kind nobody registered is a box of plain text', () => {
    draw('Unheard of')
    expect(screen.getByRole('textbox')).toHaveValue('3')
  })
})
