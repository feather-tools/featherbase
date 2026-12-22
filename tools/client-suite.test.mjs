import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { clientSuite } from './client-suite.mjs'

const suite = path.join('/platform', 'apps', 'web')
const asIfFrom = path.join(suite, 'test', 'client-suite.ts')
const resolveWith = async (id, importer) => {
  const calls = []
  const plugin = clientSuite(suite)
  const result = await plugin.resolveId.call({ resolve: async (...args) => { calls.push(args); return { id: `resolved:${args[0]}` } } }, id, importer, {})
  return { result, from: calls[0]?.[1] }
}

test("a client's platform-suite file resolves every bare name as the suite's own file would (#1570)", async () => {
  const importer = '/platform/client-apps/acme/platform-suite/web/board.test.tsx'
  assert.equal((await resolveWith('feather-testing-postgres', importer)).from, asIfFrom)
  assert.equal((await resolveWith('./helpers', importer)).result, null)
})

test("a client package's own file gets the platform's kit, SDK and React from the suite, and keeps its other packages (#1675)", async () => {
  const importer = '/platform/client-apps/acme/board/src/page.tsx'
  // The client's root install holds types-only packs of the kit and the SDK: in the platform's suite the
  // real ones are the platform's own, with the suite's one React.
  for (const id of ['@featherbase/ui-kit', '@featherbase/ui-kit/icons', '@featherbase/sdk', 'react', 'react/jsx-runtime', 'react-dom/client'])
    assert.equal((await resolveWith(id, importer)).from, asIfFrom, id)
  for (const id of ['date-fns', '@acme/shared', '@featherbase/app-test-kit']) assert.equal((await resolveWith(id, importer)).result, null, id)
  assert.equal((await resolveWith('@featherbase/sdk', '/platform/apps/web/src/main.tsx')).result, null, "the platform's own files are left alone")
})
