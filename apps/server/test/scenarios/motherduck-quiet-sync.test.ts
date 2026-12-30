// motherduck-accounts: the sync writes an account only when something about it changed.
import { afterEach, expect, vi } from 'vitest'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { overrideVariable } from '../../src/env'
import { sql } from '../../src/db'
import { _setMotherDuckUsersFetch, syncMotherDuckAccounts } from '../../src/motherduck-accounts'

const scenario = scenarioFor(test, 'motherduck-accounts')
afterEach(() => { vi.useRealTimers(); _setMotherDuckUsersFetch(null); overrideVariable('MOTHERDUCK_TOKEN', undefined) })

scenario('A quiet day, and a day with one change', async ({ admin: _admin }, step) => {
  // The accounts as they are stored, and the lines of their history.
  const kept = async () => ({
    accounts: await sql`select * from motherduck_account order by username`,
    history: (await sql`select count(*)::int as n from version where ref_table = 'MotherDuck Account'`)[0]!.n as number,
  })
  let raviRoles = ['readers'], before!: Awaited<ReturnType<typeof kept>>
  const run = async (day: string) => { vi.setSystemTime(new Date(`${day}T04:00:00Z`)); return syncMotherDuckAccounts() }
  await step(/^the sync read/, async () => {
    overrideVariable('MOTHERDUCK_TOKEN', 'md-read-token')
    _setMotherDuckUsersFetch(async () => Response.json({ users: [{ id: 'md-asha', username: 'asha_reports', roles: ['readers'] }, { id: 'md-ravi', username: 'ravi_md', roles: raviRoles }], next_page_token: null }))
    vi.useFakeTimers({ toFake: ['Date'] })
    expect(await run('2027-01-04')).toMatchObject({ added: 2 })
    before = await kept()
  })
  await step(/^it runs on Tuesday/, async () => { expect(await run('2027-01-05')).toMatchObject({ listed: 2, added: 0, updated: 0, removed: 0, changes: [] }) })
  await step(/^neither account was written/, async () => { expect(await kept()).toEqual(before) })
  await step(/^when MotherDuck gives "ravi_md" another role/, async () => {
    raviRoles = ['readers', 'writers']
    expect(await run('2027-01-06')).toMatchObject({ updated: 1 })
    const now = await kept()
    expect(now.accounts[0]).toEqual(before.accounts[0])
    expect(now.accounts[1]).toMatchObject({ username: 'ravi_md', roles: 'readers, writers' })
    expect(now.history).toBe(before.history + 1)
  })
})
