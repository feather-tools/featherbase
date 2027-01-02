// #1990: what counts as a control drawn by hand, and what `featherbase validate` tells an app that draws its own.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { KIT_PARTS, handMadeControls, stockImports, type ControlKind } from '../src/hand-made-controls'
import { platformSurface } from '../src/package-imports'
import { validate } from '../src/validate'

test.each<[string, string, Partial<Record<ControlKind, number>>]>([
  ['a plain button, and not the kit\'s', '<button onClick={() => go()}>Go</button><Button>Go</Button><buttonish />', { button: 1 }],
  ['a field that is typed in, whatever its type', '<input /><input type="date" /><input type={kind} />', { input: 3 }],
  ['not a tick, a radio button, a file or a hidden value, which the kit has no part for', '<input onChange={(e) => e.x > 1} type="checkbox" /><input type=\'radio\' /><input type={"file"} /><input\n type="hidden" />', {}],
  ['a tick\'s type does not excuse the field before it', '<input value={a} /><input type="checkbox" />', { input: 1 }],
  ['a field whose end is not found, rather than excuse it', '<input label={`${a}` type="checkbox"', { input: 1 }],
  ['a list to choose from and a text box', '<select><option /></select><textarea rows={2} />', { select: 1, textarea: 1 }],
  ['a window, as an element or by its role', '<dialog open /><div role="dialog" /><div role={\'alertdialog\'} /><div role={open ? "dialog" : undefined} />', { window: 4 }],
  ['a menu or pick list by its role', '<div role="menu" /><ul role="listbox" /><div role="menuitem" />', { menu: 2 }],
  ['a row of tabs by its role', '<div role="tablist"><Tab role="tab" /></div>', { tabs: 1 }],
  ['a table, as an element or by its role, and one that is both once', '<table className="w-full"><tbody /></table><div role="table" /><div role={\'grid\'} /><table className="x" role="grid" />', { table: 4 }],
  ['not the kit\'s lists, a cell, or a grid that is only laid out as one', '<RecordList table="a.b" /><DataList /><TableList /><td role="gridcell" /><div className="grid" />', {}],
  ['one element that is two kinds, as both', '<input role="combobox" />', { input: 1, menu: 1 }],
  ['not a selector, a comment or a type', 'find(\'[role="dialog"]\') // <button>\n/* <select> */ let b: HTMLButtonElement', {}],
  ['what follows a pattern such as image/*', '<input type="file" accept="image/*" /><button /> {/* a note */}', { button: 1 }],
])('counts %s', (_, source, found) => {
  expect(handMadeControls(source)).toEqual(found)
})

test('a stock component library, or its parts copied into a folder, is found by what is imported', () => {
  expect(stockImports([
    "import { Button } from '@/components/ui/button'",
    "import { Dialog } from '../components/ui'",
    "export { Menu } from '@base-ui/react/menu'",
    "import * as Popover from '@radix-ui/react-popover'",
    "const { Command } = await import('cmdk')",
    "import '../../../packages/ui-kit/src/ui/dialog'",
    "import { Button, TextInput } from '@featherbase/ui-kit'",
    "import { FormView } from './components/FormView'",
    "// import { Dialog } from 'radix-ui'",
  ].join('\n'))).toEqual(['@/components/ui/button', '../components/ui', '@base-ui/react/menu', '@radix-ui/react-popover', 'cmdk', '../../../packages/ui-kit/src/ui/dialog'])
})

test('every part named in place of a hand-made control is one the kit exports', () => {
  const kit = platformSurface().get('@featherbase/ui-kit')!
  expect(Object.values(KIT_PARTS).flatMap(({ parts }) => parts).filter((part) => !kit.has(part))).toEqual([])
})

test('validate shows an app the controls it draws by hand, and refuses nothing for it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'hand-made-controls-'))
  try {
    cpSync(resolve(__dirname, '../../../test-apps/other'), join(root, 'other'), { recursive: true })
    const before = await validate({ paths: [root] })
    writeFileSync(join(root, 'other', 'page.tsx'), "import { Dialog } from './components/ui/dialog'\nexport const Page = () => <><button /><button /><textarea /><table /></>\n")
    writeFileSync(join(root, 'other', 'side.tsx'), 'export const Side = () => <button />\n')
    writeFileSync(join(root, 'other', 'page.test.tsx'), 'export const Test = () => <button />\n')
    const after = await validate({ paths: [root] })
    const where = expect.stringContaining('other')
    expect(after.listed.filter((each) => !before.listed.some((had) => had.message === each.message))).toEqual([
      { where, message: 'draws its own <button>: 3 (page.tsx: 2, side.tsx: 1): use Button, ChipButton or Segmented of @featherbase/ui-kit' },
      { where, message: 'draws its own <textarea>: 1 (page.tsx: 1): use TextArea of @featherbase/ui-kit' },
      { where, message: 'draws its own table: 1 (page.tsx: 1): use RecordList for records, or DataList for what is not a record, of @featherbase/ui-kit' },
      { where, message: 'imports a stock component (page.tsx: ./components/ui/dialog): a screen takes its controls from @featherbase/ui-kit' },
    ])
    expect([after.ok, after.errors]).toEqual([before.ok, before.errors])
  } finally { rmSync(root, { recursive: true, force: true }) }
})
