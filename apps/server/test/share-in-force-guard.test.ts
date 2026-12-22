import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

// #1661: a share that ended or was taken back must close the record everywhere at once. So everything that asks
// who may open a row reads `share_in_force`; the table itself is only counted, written and cleaned up, here:
const READS_THE_TABLE: Record<string, number> = {
  'apps.ts': 1, // an uninstalled app's Tables take their shares with them
  'document.ts': 1, // a deleted row takes its ended shares with it
  'purge.ts': 1, // counts what a purge would take
  'read-only-copy.ts': 1, // a dropped copy's shares
  'runtime-actions.ts': 2, // setReaders replaces an app's own
  'shares.ts': 5, // gives, changes and takes back
  'table-engine.ts': 1, // a dropped Table's shares
}

test('access is decided from the shares in force, never the share table', () => {
  const src = join(import.meta.dirname, '../src')
  const found: Record<string, number> = {}
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts'))) {
    const uses = readFileSync(join(src, file), 'utf8').match(/\b(?:from|join)\s+(?:featherbase\.)?"?share"?(?![\w'])/g)?.length ?? 0
    if (uses) found[file] = uses
  }
  expect(found).toEqual(READS_THE_TABLE)
})
