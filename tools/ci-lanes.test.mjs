import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lanesFor, mergePathFiles, pack } from './ci-lanes.mjs'

test('every file lands in exactly one lane', () => {
  const files = Array.from({ length: 40 }, (_, i) => `f${i}.test.ts`)
  const lanes = pack(files, Object.fromEntries(files.map((f, i) => [f, i * 10])), 6)
  assert.deepEqual(lanes.flatMap(lane => lane.files).sort(), [...files].sort())
})

test('lanes are balanced by time, not by count', () => {
  const lanes = pack(['slow', 'a', 'b', 'c', 'd'], { slow: 100, a: 25, b: 25, c: 25, d: 25 }, 2)
  assert.deepEqual(lanes.map(lane => lane.total).sort(), [100, 100])
  assert.deepEqual(lanes.find(lane => lane.files.includes('slow')).files, ['slow'])
})

test('a file with no timing counts as the median', () => {
  const lanes = pack(['new', 'x', 'y', 'z'], { x: 10, y: 20, z: 30 }, 1)
  assert.equal(lanes[0].total, 80)
})

test('the packing is the same on every runner', () => {
  const files = ['c', 'a', 'b', 'd']
  assert.deepEqual(pack(files, {}, 3), pack([...files].reverse(), {}, 3))
})

test('each runner takes its own consecutive lanes, numbered from 1', () => {
  const lanes = pack(Array.from({ length: 9 }, (_, i) => `f${i}`), {}, 9)
  const all = [1, 2, 3].flatMap(runner => lanesFor(lanes, runner, 3).map(lane => lane.index))
  assert.deepEqual(all, [1, 2, 3, 4, 5, 6, 7, 8, 9])
})

test("Equipment's tests are left to nightly; everything else stays", () => {
  const files = [
    '../../client-apps/jeyarama/platform-suite/server/equipment.test.ts',
    '../../client-apps/jeyarama/platform-suite/server/equipment-custody.test.ts',
    '../../client-apps/jeyarama/platform-suite/web/equipment-tagging.test.tsx',
    '../../client-apps/jeyarama/platform-suite/server/dash.test.ts',
    'test/equipment-like.test.ts',
    'test/records.test.ts',
  ]
  assert.deepEqual(mergePathFiles(files), [
    '../../client-apps/jeyarama/platform-suite/server/dash.test.ts',
    'test/equipment-like.test.ts',
    'test/records.test.ts',
  ])
})
