// Screens stay on the UI kit (#1990, CLAUDE.md § UI rules): a screen takes its buttons, fields, windows, menus and tabs
// from @featherbase/ui-kit, never makes its own. This guard reads source, like record-links-guard.test.ts. It counts, per
// file and per kind, the controls still drawn by hand: the counts below may only go down, and no other file may have one.
// Converting a file lowers its count here in the same commit. What is counted, and the kit's part for each, is in
// apps/server/src/hand-made-controls.ts; `featherbase validate` shows a client's apps the same.
// The kit itself is not read: it is where the controls are made.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { KIT_PARTS, handMadeControls, inPlaceOf, stockImports, type ControlKind } from 'server/src/hand-made-controls'

const ROOT = join(__dirname, '../../..')
type Counts = Partial<Record<ControlKind, number>>

/** The controls drawn by hand on 1-Jan-2027, when this check arrived. */
const ALLOWED: Record<string, Counts> = {
}

const SCREENS = ['apps/web/src', 'example-apps', 'client-apps/made_up_client', 'packages']
const screens = () => execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', ...SCREENS], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter((file) => /\.(tsx|jsx)$/.test(file) && !file.startsWith('packages/ui-kit/')
    && !/\.(test|stories)\.|(^|\/)(test|tests|e2e|dist)\//.test(file) && existsSync(join(ROOT, file)))
const source = (file: string) => (existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), 'utf8') : '')
const kinds = Object.keys(KIT_PARTS) as ControlKind[]

test('no screen draws a control by hand beyond what was there when this check arrived', () => {
  const grown = screens().flatMap((file) => {
    const found = handMadeControls(source(file))
    return kinds.filter((kind) => (found[kind] ?? 0) > (ALLOWED[file]?.[kind] ?? 0))
      .map((kind) => `${file}: ${found[kind]} ${KIT_PARTS[kind].drawn} by hand, ${ALLOWED[file]?.[kind] ?? 0} allowed. ${inPlaceOf(kind)}; if the kit lacks it, add it to the kit`)
  })
  expect(grown).toEqual([])
})

test('a file that draws fewer by hand has its allowance lowered, so the counts only go down', () => {
  const stale = Object.entries(ALLOWED).flatMap(([file, allowed]) => {
    const found = handMadeControls(source(file))
    return kinds.filter((kind) => (found[kind] ?? 0) < (allowed[kind] ?? 0)).map((kind) => `${file}: ${kind} is ${found[kind] ?? 0} now, ${allowed[kind]} allowed. Lower it`)
  })
  expect(stale).toEqual([])
})

test('no screen imports a stock component: the kit restyles it once, for every screen', () => {
  expect(screens().flatMap((file) => stockImports(source(file)).map((from) => `${file} imports ${from}. Use the part @featherbase/ui-kit exports; if it lacks one, add it to the kit`))).toEqual([])
})
