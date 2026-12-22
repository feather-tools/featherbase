#!/usr/bin/env node
// The UI kit has one public list (packages/ui-kit/src/index.ts) and no `./internal` entry since
// 22-Dec-2026. This moves every platform import of `@featherbase/ui-kit/internal` to
// `@featherbase/ui-kit`. Rerun it after merging a branch that still imports the old entry:
//
//   node tools/one-ui-kit-entry.mjs        # rewrites, and lists each file it changed
//
// It touches only the platform's own source (apps/web, packages). A test that writes the old
// specifier on purpose, to see `featherbase validate` refuse it, lives in apps/server and is left.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OLD = /(['"])@featherbase\/ui-kit\/internal\1/g
function grep() {
  try { return execFileSync('git', ['grep', '-l', '@featherbase/ui-kit/internal', '--', 'apps/web', 'packages'], { cwd: root, encoding: 'utf8' }) }
  catch (error) { if (error.status === 1) return ''; throw error } // git grep: 1 means no file matched
}
const files = grep().split('\n').filter((file) => /\.(ts|tsx|mts|js|jsx|mjs)$/.test(file))
for (const file of files) {
  const path = join(root, file)
  const before = readFileSync(path, 'utf8')
  const after = before.replace(OLD, '$1@featherbase/ui-kit$1')
  if (after !== before) { writeFileSync(path, after); console.log(file) }
}
console.log(`${files.length} files moved to @featherbase/ui-kit`)
