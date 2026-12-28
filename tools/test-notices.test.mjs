import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { hookAnswer, missingTests, noticesFor, promisedTests, reasonsIn, report, slowOnes } from './test-notices.mjs'

const kinds = (file, text, before) => noticesFor(file, text, before).map((notice) => notice.kind)
const WEB = 'apps/web/test/tags.test.tsx'

test('a browser test is noticed, unless it is a tour', () => {
  const text = "test('x', async ({ session }) => {})"
  assert.deepEqual(kinds('apps/web/e2e/tags.spec.ts', text), ['browser'])
  assert.deepEqual(kinds('apps/web/tours/tags.tour.ts', text), [])
})

test('a pretend server is noticed in a screen test, and the page\'s own calls are not one', () => {
  for (const pretend of ['const calls = { get } as unknown as PlatformCalls', 'const calls: PlatformCalls = { get }', "vi.stubGlobal('fetch', vi.fn())", "vi.spyOn(globalThis, 'fetch').mockResolvedValue(x)"])
    assert.deepEqual(kinds(WEB, pretend), ['pretend server'], pretend)
  assert.deepEqual(kinds(WEB, 'const calls: PlatformCalls = { ...pageCalls, get }'), [])
  assert.deepEqual(kinds('apps/server/test/x.test.ts', "vi.stubGlobal('fetch', vi.fn())"), [])
})

test('raw code is noticed only where the Session is not used at all', () => {
  assert.deepEqual(kinds(WEB, 'await userEvent.click(x)'), ['raw'])
  assert.deepEqual(kinds('apps/web/tours/a.tour.ts', "await page().getByRole('button').click()"), ['raw'])
  assert.deepEqual(kinds(WEB, "await onScreen().clickButton('Save'); fireEvent.focus(x)"), [])
})

test('a reason in the file settles its own kind and no other', () => {
  const text = '// why pretend server: the answer must be late\nfoo as PlatformCalls\nuserEvent.click(x)'
  assert.deepEqual(kinds(WEB, text), ['raw'])
  assert.deepEqual(reasonsIn(text), [{ kind: 'pretend server', reason: 'the answer must be late' }])
  assert.deepEqual(kinds(WEB, '// why raw:\nuserEvent.click(x)'), ['raw'], 'an empty reason is none')
})

test('what a file did before the change is not asked about', () => {
  assert.deepEqual(kinds(WEB, 'userEvent.click(x) // more', 'userEvent.click(x)'), [])
  assert.deepEqual(kinds('apps/web/src/Tags.tsx', 'userEvent.click(x)'), [])
})

test('a slow test is named with its time, unless its file says why', () => {
  const suite = { testResults: [{ name: '/r/a.test.ts', assertionResults: [{ title: 'quick', duration: 40 }, { title: 'long', duration: 6100 }] }] }
  assert.match(slowOnes(suite, { root: '/r', read: () => '' })[0].says, /"long" took 6\.1 s/)
  assert.deepEqual(slowOnes(suite, { root: '/r', read: () => '// why slow: it waits for a real clock' }), [])
})

test('a promise whose test is not there, or that names none, is said', () => {
  const table = ['| Promise | Who decides it | Test |', '|---|---|---|', "| One tag | the server | `a row carries a tag once`, `it's gone` |", '| Undo | the screen | |'].join('\n')
  const promises = promisedTests(table)
  assert.deepEqual(promises, [{ promise: 'One tag', tests: ['a row carries a tag once', "it's gone"] }, { promise: 'Undo', tests: [] }])
  assert.deepEqual(missingTests(promises, ["test('a row carries a tag once', () => {})"]), [{ promise: 'One tag', name: "it's gone" }, { promise: 'Undo', name: null }])
  assert.deepEqual(missingTests(promises.slice(0, 1), ["test('a row carries a tag once')", "test('it\\'s gone')"]), [])
})

test('the hook adds context and decides nothing', () => {
  const see = { file: (path) => `file ${path}`, change: () => 'all' }
  const answer = (call) => hookAnswer(call, see)
  assert.deepEqual(JSON.parse(answer({ hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: '/a.test.ts' } })), { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'file /a.test.ts' } })
  assert.deepEqual(JSON.parse(answer({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'gh pr merge 1 --merge --auto' } })).hookSpecificOutput, { hookEventName: 'PreToolUse', additionalContext: 'all' })
  assert.equal(answer({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'gh pr view 1' } }), '')
})

test('the report asks, and lists the reasons given', () => {
  const text = report([{ file: 'a.test.tsx', kind: 'raw', says: 'is raw.' }], [{ file: 'b.test.tsx', kind: 'slow', reason: 'a real clock' }])
  assert.match(text, /`a\.test\.tsx` is raw\. Keep it with `\/\/ why raw: …`/)
  assert.match(text, /`b\.test\.tsx`, slow: a real clock/)
  assert.equal(report([], []), '')
})

test('it never fails, even on input it cannot read', () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./test-notices.mjs', import.meta.url)), '--hook'], { input: 'not json', encoding: 'utf8' })
  assert.equal(run.status, 0)
  assert.equal(run.stdout, '')
})
