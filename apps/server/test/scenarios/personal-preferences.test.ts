// #1673: a person's own choices in an app, as the server keeps them: only ever the signed-in person's, also while they
// view as or act as someone, and small. How a page uses them (#1800) is in apps/web/test/scenarios/saved-choices.test.tsx.
import { afterEach, describe, expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { choiceIn } from 'shared'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { actAsWorld, answer, exit, removeActAsApps, send, start } from '../act-as-app'

const scenario = scenarioFor(test, 'personal-preferences')
afterEach(removeActAsApps)

const APP = 'actionproof'
const at = (name = 'layout', app = APP) => `/api/app_choices/${app}/${encodeURIComponent(name)}`
const save = (as: TestClient, value: unknown, name?: string, app?: string) => answer(send(as, 'PUT', at(name, app), { value }))
const saveFor = (as: TestClient, record: string, value: unknown, name: string) => answer(send(as, 'PUT', at(name), { value, per: record }))
const all = async (as: TestClient, app = APP) => (await as.get<{ choices: Record<string, unknown> }>(`/api/app_choices/${app}`)).choices
const kept = async (as: TestClient, name = 'layout', record?: string) => choiceIn(await all(as), name, record) ?? null
const LARGEST = 8 * 1024
/** Text whose JSON is `bytes` long. */
const text = (bytes: number) => 'x'.repeat(bytes - 2)

// The spec's "other" is any app; this suite's is the one with View as and Act as declared.
describe('personal-preferences', () => {
  scenario('Choices stay one\'s own while viewing as someone', async ({ admin, createUser }, step) => {
    const { ravi: tester, meena: bala } = await actAsWorld(admin, createUser)
    await step('Bala\'s choice "layout" in "other" is "Table" and the tester\'s is "List"', async () => {
      expect([await save(bala, 'Table'), await save(tester, 'List')]).toEqual([[200, ''], [200, '']])
    })
    await step('the tester views as Bala', async () => expect(await answer(start(tester, bala.user))).toEqual([200, '']))
    await step('the page of "other" reads the tester\'s "List"', async () => expect(await kept(tester)).toBe('List'))
    await step('the tester saves "Tiles" while viewing as Bala', async () => expect(await save(tester, 'Tiles')).toEqual([200, '']))
    await step('the tester\'s choice is "Tiles" and Bala\'s is still "Table"', async () => {
      expect([await kept(tester), await kept(bala)]).toEqual(['Tiles', 'Table'])
      await exit(tester)
      expect(await kept(tester)).toBe('Tiles')
    })
  })

  scenario('A choice that is too large is refused', async ({ admin, createUser }, step) => {
    const { meena: asha } = await actAsWorld(admin, createUser)
    let refused!: readonly [number, string]
    await step('Asha\'s choice "layout" in "other" is "Tiles"', () => save(asha, 'Tiles'))
    await step('a page saves a choice "layout" of more than 8 KB for Asha', async () => { refused = await save(asha, text(LARGEST + 1)) })
    await step('it is refused, saying how large a choice may be', () => expect(refused).toEqual([417, 'A choice may hold up to 8 KB']))
    await step('Asha\'s choice "layout" is still "Tiles"', async () => expect(await kept(asha)).toBe('Tiles'))
  })

  scenario('A choice kept for each record makes room for the newest', async ({ admin, createUser }, step) => {
    const { meena: asha } = await actAsWorld(admin, createUser)
    const wide = (n: number) => `${n}`.padEnd(1000, '.')
    await save(asha, 'Tiles')
    await step('Asha\'s choice "width" in "other" is kept for each record she opens', () => saveFor(asha, 'record 1', wide(1), 'width'))
    await step('she has made it for more records than there is room for', async () => {
      for (let n = 2; n <= 9; n++) expect(await saveFor(asha, `record ${n}`, wide(n), 'width')).toEqual([200, ''])
    })
    await step('the newest are kept', async () => {
      for (let n = 3; n <= 9; n++) expect(await kept(asha, 'width', `record ${n}`)).toBe(wide(n))
    })
    await step('the oldest is gone', async () => expect(await kept(asha, 'width', 'record 1')).toBeNull())
    await step('her other choices in "other" are untouched', async () => expect(await kept(asha)).toBe('Tiles'))
  })
})

describe('an app\'s choices (#1673)', () => {
  const asha = async (admin: TestClient, createUser: CreateUserFn) => (await actAsWorld(admin, createUser)).meena

  test('while acting as someone they are the tester\'s own too', async ({ admin, createUser }) => {
    const { priya, meena } = await actAsWorld(admin, createUser)
    await save(meena, 'Table')
    expect(await answer(start(priya, meena.user))).toEqual([200, ''])
    expect(await kept(priya)).toBeNull()
    expect(await save(priya, 'Tiles')).toEqual([200, ''])
    expect([await kept(priya), await kept(meena)]).toEqual(['Tiles', 'Table'])
  })

  test('a request that is not JSON is refused, and the choice stays', async ({ admin, createUser }) => {
    const as = await asha(admin, createUser)
    await save(as, 'Table')
    const res = await as.fetch(at(), { method: 'PUT', headers: { 'content-type': 'application/json', 'X-Featherbase-App-Version': 'actionproof@1.0.0' }, body: '{ "value":' })
    expect([res.status, await kept(as)]).toEqual([400, 'Table'])
  })

  test('each choice is kept beside the others, whatever it holds, and null clears one', async ({ admin, createUser }) => {
    const as = await asha(admin, createUser)
    for (const [name, value] of [['layout', 'Tiles'], ['open', false], ['columns', ['a', 'b']], ['__proto__', { wide: true }]] as const)
      expect(await save(as, value, name)).toEqual([200, ''])
    expect([await kept(as), await kept(as, 'open'), await kept(as, 'columns'), await kept(as, '__proto__')]).toEqual(['Tiles', false, ['a', 'b'], { wide: true }])
    expect(await save(as, null)).toEqual([200, ''])
    expect([await kept(as), await kept(as, 'open'), await kept(as, 'constructor')]).toEqual([null, false, null])
  })

  test('a choice for one record is changed and cleared without touching another\'s, and changing it makes it the newest', async ({ admin, createUser }) => {
    const as = await asha(admin, createUser)
    const wide = 'x'.repeat(2500)
    for (const record of ['a', 'b', 'c']) await saveFor(as, record, wide, 'width')
    await saveFor(as, 'a', wide.toUpperCase(), 'width')
    await saveFor(as, 'd', wide, 'width')
    expect([await kept(as, 'width', 'a'), await kept(as, 'width', 'b'), await kept(as, 'width', 'c'), await kept(as, 'width', 'd')]).toEqual([wide.toUpperCase(), null, wide, wide])
    for (const record of ['a', 'c', 'd']) expect(await saveFor(as, record, null, 'width')).toEqual([200, ''])
    expect(await all(as)).toEqual({})
  })

  test('the platform keeps a person\'s own beside the apps\'', async ({ admin, createUser }) => {
    const as = await asha(admin, createUser)
    expect(await save(as, true, 'sidebar.collapsed', 'featherbase')).toEqual([200, ''])
    expect([await all(as, 'featherbase'), await all(as)]).toEqual([{ 'sidebar.collapsed': true }, {}])
  })

  test('one app\'s choices for a person stop at 64 KB, and clearing one makes room', async ({ admin, createUser }) => {
    const as = await asha(admin, createUser)
    for (let i = 0; i < 7; i++) expect(await save(as, text(LARGEST), `big ${i}`)).toEqual([200, ''])
    expect(await save(as, text(LARGEST), 'one too many')).toEqual([417, 'This app\'s choices for you are full: they may hold up to 64 KB together'])
    expect([await kept(as, 'one too many'), await kept(as, 'big 0')]).toEqual([null, text(LARGEST)])
    await save(as, null, 'big 0')
    expect(await save(as, text(LARGEST), 'one too many')).toEqual([200, ''])
  })

  test('an app that isn\'t running here, a name too long and a save with no value are refused', async ({ admin, createUser }) => {
    const as = await asha(admin, createUser)
    expect(await answer(as.fetch('/api/app_choices/no_such_app'))).toEqual([404, 'No such app'])
    expect(await save(as, 'Tiles', 'layout', 'no_such_app')).toEqual([404, 'No such app'])
    expect(await save(as, 'Tiles', 'n'.repeat(81))).toEqual([417, 'A choice\'s name may be up to 80 characters'])
    expect(await saveFor(as, 'r'.repeat(501), 'Tiles', 'layout')).toEqual([417, 'What a choice is kept for may be named in up to 500 characters'])
    expect(await answer(send(as, 'PUT', at(), {}))).toEqual([400, 'Expected { value }'])
  })
})
