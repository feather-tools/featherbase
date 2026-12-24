import { expect, test } from 'vitest'
import { declaresOwnPages } from '../src/installed-app-ledger'

// #659: read from the installed_app row alone, so an app whose files are missing here never hands its Tables back
// to the Admin.
test.for([
  ['an app with a client', { runtime_package: true, manifest: { client: 'client' } }, true],
  ['one whose declaration was stored as text', { runtime_package: true, manifest: '{"client":"client"}' }, true],
  ['one used through the Admin', { runtime_package: true, manifest: '{"title":"Orders"}' }, false],
  ['one whose declaration cannot be read', { runtime_package: true, manifest: '{"client":' }, true],
  ['one with no declaration kept', { runtime_package: true, manifest: null }, true],
  ['one registered in code', { runtime_package: false, manifest: { client: 'client' } }, false],
] as const)('%s: pages of its own is %#', ([, row, own]) => {
  expect(declaresOwnPages(row)).toBe(own)
})
