import { expect, test } from 'vitest'
import { csvText } from '@featherbase/ui-kit'

test('a CSV quotes what would break a row, and keeps a cell a spreadsheet would run as text', () => {
  expect(csvText([['Name', 'Note', 'Gap'], ['Asha, "Ash"', '=1+1', -4], ['Ben', '@home', '-12.5'], ['+cmd', 'two\nlines', 0]]))
    .toBe('Name,Note,Gap\n"Asha, ""Ash""",\'=1+1,-4\nBen,\'@home,-12.5\n\'+cmd,"two\nlines",0')
})
