// #2034 (CLAUDE.md § UI rules): a prototype is made of the kit's parts, like the screen it becomes. This guard reads
// source, as hand-made-controls-guard.test.ts does. Every file of src/prototypes must pass the prototype's rules
// (apps/server/src/prototype-check.ts), and the two parts that exist for prototypes alone, PrototypeFrame and NotInKit,
// appear in no built screen: a part still marked "not in the kit yet" is decided, and added to the kit, before its
// screen is built.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { kitGaps, prototypeFaults } from 'server/src/prototype-check'

const ROOT = join(__dirname, '../../..')
const PROTOTYPES = 'apps/web/src/prototypes/'
const listed = (...folders: string[]) => execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', ...folders], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter((file) => /\.(tsx?|jsx?)$/.test(file) && existsSync(join(ROOT, file)))
const source = (file: string) => readFileSync(join(ROOT, file), 'utf8')

test('every prototype is made of the kit alone', () => {
  expect(listed(PROTOTYPES).flatMap((file) => prototypeFaults(source(file)).map((fault) => `${file} ${fault}`))).toEqual([])
})

test('no built screen holds a part marked "not in the kit yet", or the prototype strip', () => {
  const screens = listed('apps/web/src', 'example-apps', 'client-apps/made_up_client', 'packages/sdk')
    .filter((file) => !file.startsWith(PROTOTYPES) && !file.startsWith('apps/web/src/prototype/') && !/\.(test|stories)\.|(^|\/)(test|tests|e2e|dist)\//.test(file))
  const marked = screens.filter((file) => /<(NotInKit|PrototypeFrame)\b/.test(source(file)))
  expect(marked.map((file) => `${file} still draws a prototype's part. On the issue's branch that is the prototype; before the screen is built, the part it marks goes into @featherbase/ui-kit and the mark goes`)).toEqual([])
})

describe('each rule catches what it is for and nothing else', () => {
  const kit = "import { Button } from '@featherbase/ui-kit'\n"
  test.each([
    ['a button drawn by hand', `${kit}export default () => <button type="button">Save</button>`, /draws its own/],
    ['a style of its own', `${kit}export default () => <div style={{ gap: 4 }}><Button>Save</Button></div>`, /sets a style of its own/],
    ['a colour written out', `${kit}export default () => <Button className="bg-[#1c2126]">Save</Button>`, /writes a colour out/],
    ['a colour function', `${kit}export default () => <Button className="text-[rgb(0_0_0)]">Save</Button>`, /writes a colour out/],
    ['a part from the web app', `${kit}import { ListView } from '../components/ListView'\nexport default () => <ListView />`, /imports \.\.\/components\/ListView/],
    ['a stock library', `import * as Dialog from '@radix-ui/react-dialog'\nexport default () => <Dialog.Root />`, /imports @radix-ui\/react-dialog/],
  ])('%s is refused', (_what, code, said) => {
    expect(prototypeFaults(code).join('\n')).toMatch(said)
  })

  test('the kit, React, the shared names and a neighbour are all a prototype needs', () => {
    const code = `// #2034: an issue number is not a colour\nimport { useState } from 'react'\nimport { Button, NotInKit } from '@featherbase/ui-kit'\nimport type { PersonLabel } from 'shared'\nimport { ROWS } from './rows'\nexport default () => <NotInKit part="Day picker"><Button className="mt-2 text-ink-muted">Pick</Button></NotInKit>`
    expect(prototypeFaults(code)).toEqual([])
    expect(kitGaps(code)).toEqual(['Day picker'])
  })
})
