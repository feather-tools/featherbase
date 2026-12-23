// A page is a React component saved at run time (ADR 0034). The server turns it into code the frame can run when it
// is saved, and says what is wrong with it, line by line, before anything is kept.
import { expect, test } from 'vitest'
import { PLATFORM_MODULES } from '../../../packages/sdk/vite.mjs'
import { PAGE_IMPORTS, compilePage } from '../src/page-code'

const page = (body: string, imports = "import { TableList } from '@featherbase/ui-kit'") => `${imports}\nexport default function Page() {\n  return ${body}\n}\n`

test('a page compiles to code that asks for the platform\'s modules by name', async () => {
  const made = await compilePage(page('<TableList table="Task" without={["bulk"]} />'))
  expect(made.mistakes).toEqual([])
  expect(made.code).toContain('require("@featherbase/ui-kit")')
  expect(made.code).toContain('require("react/jsx-runtime")')
  expect(made.code).not.toContain('<TableList')
})

test('TypeScript in a page is taken off', async () => {
  const made = await compilePage(page('<p>{count}</p>', 'const count: number = 2'))
  expect(made.mistakes).toEqual([])
  expect(made.code).not.toContain(': number')
})

test('a page may import exactly what an app\'s page may', () => {
  expect([...PAGE_IMPORTS].sort()).toEqual([...PLATFORM_MODULES].sort())
})

test('an import from anywhere else is refused, with its line', async () => {
  const made = await compilePage(page('<p>{chunk([1, 2], 1).length}</p>', "import { chunk } from 'lodash'"))
  expect(made.code).toBeNull()
  expect(made.mistakes).toEqual(['Line 1: a page may import only from react, @featherbase/ui-kit and @featherbase/sdk, not "lodash"'])
})

test('a page that does not parse says where', async () => {
  const made = await compilePage(page('<TableList table="Task" >'))
  expect(made.code).toBeNull()
  expect(made.mistakes[0]).toMatch(/^Line \d+: /)
})

test('every mistake is named, not only the first', async () => {
  const made = await compilePage("import a from 'one'\nimport b from 'two'\nexport default function Page() { return <p>{a}{b}</p> }")
  expect(made.mistakes).toHaveLength(2)
})

test('a page with no component to draw is refused', async () => {
  const made = await compilePage('export const helper = 1')
  expect(made.mistakes).toEqual(['A page needs the component to draw: export default function Page() { … }'])
})

test('the same source is compiled once', async () => {
  const source = page('<p>Hello</p>', '')
  expect(await compilePage(source)).toBe(await compilePage(source))
})

test('the Tables a page names are found, each with its line', async () => {
  const source = "import { TableList } from '@featherbase/ui-kit'\nimport { useRows } from '@featherbase/sdk'\nexport default function Page() {\n  const open = useRows('Task', {})\n  return <><TableList table=\"Reorder Line\" /><TableList table={'Task'} /></>\n}"
  const made = await compilePage(source)
  expect(made.tables).toEqual([{ table: 'Task', line: 4 }, { table: 'Reorder Line', line: 5 }, { table: 'Task', line: 5 }])
})

// A page is compiled alone: nothing on the server's disk is read for it, whatever it asks to import.
test('an import worked out when the page runs is refused, and no file of the server is read', async () => {
  for (const asked of ['import(`./${name}.json`)', "require('./' + name)", 'import(name)']) {
    const page = await compilePage(`const name = 'package'\nexport default function Page() {\n  void ${asked}\n  return <p>Plan</p>\n}\n`)
    expect(page.code, asked).toBeNull()
    expect(page.mistakes, asked).toEqual(['Line 3: a page imports by name only, from react, @featherbase/ui-kit and @featherbase/sdk'])
  }
})

test('a file of the server named outright is refused like any other import', async () => {
  const page = await compilePage("import facts from './package.json'\nexport default function Page() {\n  return <p>{String(facts)}</p>\n}\n")
  expect(page).toMatchObject({ code: null, mistakes: ['Line 1: a page may import only from react, @featherbase/ui-kit and @featherbase/sdk, not "./package.json"'] })
})
