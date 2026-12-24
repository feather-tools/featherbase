// #1861: a question that may cost only so much of the database's time.
import { describe, expect } from 'vitest'
import { sql, withinTime } from '../src/db'
import { test } from './pg-test'

const limit = async () => String((await sql`select current_setting('statement_timeout') as at`)[0]!.at)

describe('withinTime', () => {
  test('answers undefined past its time, over all its statements, and leaves the limit as it was', async ({ admin }) => {
    void admin
    const was = await limit()
    expect(await withinTime(5000, async () => 'found')).toBe('found')
    expect(await withinTime(50, async () => sql`select pg_sleep(5)`)).toBeUndefined()
    let asked = 0
    expect(await withinTime(200, async (inTime) => {
      for (; asked < 20; asked++) { await inTime(); await sql`select pg_sleep(0.05)` }
    })).toBeUndefined()
    expect(asked).toBeLessThan(5)
    expect(await limit()).toBe(was)
  })

  test('any other failure is still one', async ({ admin }) => {
    void admin
    await expect(withinTime(5000, async () => sql`select 1 / 0`)).rejects.toThrow('division by zero')
  })
})
