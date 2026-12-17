// What `test.yml` runs (#1596, #1599). No scoping by changed paths: when CI
// runs, everything on the merge path runs.
//
//   merge_group, a manual run, or a PR labelled `run-ci`  -> the merge path
//   the nightly schedule (or a manual run asking for it)  -> everything, coverage included
//   any other pull request push                           -> nothing; the gates pass through
//
// Reads EVENT, LABELS (a JSON array) and NIGHTLY from the environment and
// writes `ci` and `nightly` to $GITHUB_OUTPUT.
import { appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const ASK_LABEL = 'run-ci'

export function decide({ event, labels = [], nightly = false }) {
  if (event === 'schedule' || (event === 'workflow_dispatch' && nightly)) return { ci: true, nightly: true }
  if (event === 'pull_request') return { ci: labels.includes(ASK_LABEL), nightly: false }
  return { ci: true, nightly: false }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let labels = []
  try { labels = JSON.parse(process.env.LABELS || '[]') ?? [] } catch { labels = [] }
  const answer = decide({ event: process.env.EVENT, labels, nightly: process.env.NIGHTLY === 'true' })
  const lines = Object.entries(answer).map(([key, value]) => `${key}=${value}`)
  console.log(lines.join('\n'))
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`)
}
