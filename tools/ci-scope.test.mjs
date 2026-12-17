import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decide } from './ci-scope.mjs'

test('a pull request runs nothing until labelled run-ci', () => {
  assert.deepEqual(decide({ event: 'pull_request' }), { ci: false, nightly: false })
  assert.deepEqual(decide({ event: 'pull_request', labels: ['other'] }), { ci: false, nightly: false })
  assert.deepEqual(decide({ event: 'pull_request', labels: ['run-ci'] }), { ci: true, nightly: false })
})

test('the merge queue and a manual run take the merge path', () => {
  for (const event of ['merge_group', 'workflow_dispatch', 'push', undefined])
    assert.deepEqual(decide({ event }), { ci: true, nightly: false })
})

test('the schedule, or a manual run asking for it, runs nightly', () => {
  assert.deepEqual(decide({ event: 'schedule' }), { ci: true, nightly: true })
  assert.deepEqual(decide({ event: 'workflow_dispatch', nightly: true }), { ci: true, nightly: true })
  assert.deepEqual(decide({ event: 'pull_request', labels: ['run-ci'], nightly: true }), { ci: true, nightly: false })
})
