// #1800: what `featherbase validate` tells an app that keeps things in the browser by hand.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { browserWrites } from '../src/browser-writes'
import { validate } from '../src/validate'

test('writes to either storage are found by line; reads, removals and comments are not', () => {
  expect(browserWrites([
    "localStorage.setItem('a', '1') // sessionStorage.setItem('no')",
    "const kept = localStorage.getItem('a')",
    '/* localStorage.setItem(',
    "*/ window.sessionStorage",
    "  .setItem('b', '2')",
    "localStorage['c'] = '3'",
    "localStorage.d = '4'",
    "if (localStorage.length === 1) sessionStorage.removeItem('b')",
    "fetch('https://example.test/a'); store.setItem('e', '5')",
  ].join('\n'))).toEqual([1, 5, 6, 7, 9])
})

test('validate shows an app what it keeps in the browser by hand, and refuses nothing for it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'browser-writes-'))
  try {
    cpSync(resolve(__dirname, '../../../test-apps/other'), join(root, 'other'), { recursive: true })
    const before = await validate({ paths: [root] })
    writeFileSync(join(root, 'other', 'page.ts'), "\nlocalStorage.setItem('layout', 'Tiles')\nlocalStorage.setItem('width', '200')\n")
    writeFileSync(join(root, 'other', 'page.test.ts'), "localStorage.setItem('seed', '1')\n")
    const after = await validate({ paths: [root] })
    expect(before.listed.filter((each) => each.message.includes('useSavedChoice'))).toEqual([])
    expect(after.listed.filter((each) => each.message.includes('useSavedChoice'))).toEqual([
      { where: expect.stringContaining('other'), message: "keeps something in the browser's own storage (page.ts:2, page.ts:3): if it is a person's choice, useSavedChoice of @featherbase/ui-kit keeps it on every device" },
    ])
    expect([after.ok, after.errors]).toEqual([before.ok, before.errors])
  } finally { rmSync(root, { recursive: true, force: true }) }
})
