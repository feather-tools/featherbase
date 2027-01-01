// Every change to a Table's row runs the Table's whole trigger chain in one transaction (CLAUDE.md § Architecture
// invariants, 2). #1984: the row write pipeline (src/row-write.ts) is the one place that stores a row, and this guard
// reads source, like apps/web/test/record-links-guard.test.ts, to find the writes that still go round it.
// It counts, per file, the SQL statements that write the rows of a relation chosen at run time (`update ${…} set`,
// `insert into ${…}`, `delete from ${…}`): a Table's rows, whichever Table is asked for. The counts below may only go
// down, and no other file may gain one. Moving a write onto the pipeline lowers its file's count in the same commit.
// What it cannot see: a statement that names its relation in plain words (`update file set …`). Those write one known
// platform Table each and wait for a later slice (#1984).
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const ROOT = join(__dirname, '../../..')
const PIPELINE = 'apps/server/src/row-write.ts'
const ROW_WRITE = /\b(insert\s+into|update|delete\s+from)\s+\$\{/gi

/** Writes that go round the pipeline for a reason written where they are. They stay; the count still may not grow. */
const ON_PURPOSE: Record<string, { writes: number; why: string }> = {
  'apps/server/src/sources/postgres-driver.ts': { writes: 4, why: 'the statements a connected Table\'s source runs; the pipeline calls the driver (EDS-6)' },
  'apps/server/src/app-datasets.ts': { writes: 1, why: 'dataset_place_drop is the platform\'s own record, not a Table' },
  'apps/server/src/sources/table-copy.ts': { writes: 1, why: 'the keys seen during a copy, in a scratch relation, not a Table' },
}

/** The writes outside the pipeline on 1-Jan-2027, when it arrived (#1984), and person-merge.ts, which reached main the same day, less what has moved since (#2014). Each is still to be moved, or given its reason above. */
const STILL_OUTSIDE: Record<string, number> = {
  // Undo puts a row and its lines back as they were.
  'apps/server/src/act-as.ts': 4,
  'apps/server/src/actions/collection-import-revert.ts': 1,
  // A rename re-points the links to the row.
  'apps/server/src/any-table-link.ts': 1,
  // An app's removal takes its rows away.
  'apps/server/src/app-removal.ts': 2,
  'apps/server/src/document-activity.ts': 4,
  // Lines of a Sub-table (3), saveSystemRow (1: on purpose, #432: nothing a person configures may rewrite the record),
  // delete (2: left to #1966), a rename's lines and links following the row (2: the engine's sweep, #2014).
  'apps/server/src/document.ts': 8,
  'apps/server/src/jobs/sla-escalation.ts': 1,
  // Merge Into on a Person re-points what named the record folded in.
  'apps/server/src/person-merge.ts': 2,
  'apps/server/src/purge.ts': 3,
  // A row handed over to another person.
  'apps/server/src/runtime-actions.ts': 1,
  'apps/server/src/runtime-migrations.ts': 3,
  'apps/server/src/table-engine.ts': 4,
  'apps/server/src/table-rename.ts': 4,
}

const allowed = (file: string) => STILL_OUTSIDE[file] ?? ON_PURPOSE[file]?.writes ?? 0
const writesIn = (file: string) => {
  try { return readFileSync(join(ROOT, file), 'utf8').match(ROW_WRITE)?.length ?? 0 } catch { return 0 /* the file is gone */ }
}

function sources(): string[] {
  const listed = execFileSync('git', ['ls-files', 'apps/server/src'], { cwd: ROOT, encoding: 'utf8' })
  return listed.split('\n').filter((file) => file.endsWith('.ts') && file !== PIPELINE)
}

test('no file writes a Table\'s rows outside the pipeline beyond what was there when the pipeline arrived', () => {
  const grown: string[] = []
  for (const file of sources()) {
    const found = writesIn(file)
    if (found > allowed(file)) grown.push(`${file}: ${found} row write(s) outside the pipeline, ${allowed(file)} allowed — write the row through ${PIPELINE}`)
  }
  expect(grown).toEqual([])
})

test('a write moved onto the pipeline has its file\'s allowance lowered, so the count only goes down', () => {
  const stale: string[] = []
  for (const file of [...Object.keys(STILL_OUTSIDE), ...Object.keys(ON_PURPOSE)]) {
    const found = writesIn(file)
    if (found < allowed(file)) stale.push(`${file}: ${found} now, ${allowed(file)} allowed — lower it to ${found}`)
  }
  expect(stale).toEqual([])
})

// #2014: what follows a commit (Email Rules, webhooks, the after_commit hooks) is the pipeline's to run, so a caller
// cannot forget it. The files that still run the after_commit hooks themselves: each count may only go down.
const AFTER_COMMIT = /runHooks\(\s*['"`]after_commit['"`]/g
const AFTER_COMMIT_OUTSIDE: Record<string, number> = {
  // Delete (left to #1966, which rewrites it).
  'apps/server/src/document.ts': 1,
}

/** How many times each file's text matches, for the files that match at all. */
function countIn(files: string[], pattern: RegExp): Record<string, number> {
  const found: Record<string, number> = {}
  for (const file of files) {
    let n = 0
    try { n = readFileSync(join(ROOT, file), 'utf8').match(pattern)?.length ?? 0 } catch { /* the file is gone */ }
    if (n) found[file] = n
  }
  return found
}

test('no file but the pipeline runs the after_commit hooks, beyond the ones still to move', () => {
  expect(countIn([...sources(), ...Object.keys(AFTER_COMMIT_OUTSIDE)], AFTER_COMMIT)).toEqual(AFTER_COMMIT_OUTSIDE)
})

test('the count sees a call however its event is quoted', () => {
  const calls = ["runHooks('after_commit', ctx)", 'runHooks("after_commit", ctx)', 'runHooks(`after_commit`, ctx)', "runHooks(\n  'after_commit', ctx)"]
  for (const call of calls) expect(call.match(AFTER_COMMIT), call).toHaveLength(1)
  expect("runHooks('after_save', ctx)".match(AFTER_COMMIT)).toBeNull()
})

// #693, #2014: the locks a write takes before it locks a row are taken in one order, by holdBeforeRowLock
// (src/row-lock-order.ts). A path that runs the before_lock hooks by hand skips the hold that comes before them.
test('only holdBeforeRowLock runs the before_lock hooks', () => {
  expect(countIn(sources(), /runHooks\(\s*['"`]before_lock['"`]/g)).toEqual({ 'apps/server/src/row-lock-order.ts': 1 })
})
