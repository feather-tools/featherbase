// #1669: what the platform writes in the bell, for each thing that happens, and what the list makes of it.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, expect } from 'vitest'
import type { Notices } from 'shared'
import { approve, listed, notices, read, runDailyJobs, shiftsWorld, unread } from './bell-world'
import { ORDER, answer, ask, conversationWorld, loseAccess, passOn, say, yesterday } from './conversation-world'
import { preview, remove, switchOff } from './app-removal-world'
import { grantRole, makeTable } from './fixtures'
import { test } from './pg-test'
import { sandboxRequest } from './pg-test-shared'
import { actionTransaction } from '../src/action-transaction'
import { sql } from '../src/db'
import { introductionOf } from '../src/introductions'
import { drainJobs, enqueue } from '../src/jobs'
import { onEvent } from '../src/realtime'
import { discoverPackages } from '../src/runtime-packages'
import { writeNotices } from '../src/notices'

describe('what each thing that happens says', () => {
  test('a question, passed on, asked again, answered; a mention, a comment, and a reminder of a day that passed', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
    await passOn(w.ravi, question, w.dev, 'You were there')
    expect(await listed(w.dev)).toEqual(['Ravi Nair: Passed you a question on [Racks] | You were there'])
    await answer(w.dev, w.racks, question, 'The second one')
    expect(await listed(w.asha)).toEqual(['Dev Pillai: Answered your question on [Racks]'])
    await say(w.asha, w.racks, 'Are you sure?', { reply_to: question, reply_as: 'Ask Again' })
    expect((await listed(w.dev)).sort()).toContain('Asha Rao: Asked you a question again on [Racks]')
    await say(w.asha, w.lakeside, 'Seen, @ravi-1654')
    expect((await listed(w.ravi)).sort()).toEqual(['Asha Rao: Asked you a question on [Racks]', 'Asha Rao: Mentioned you in a comment on [Lakeside]'])
    await say(w.dev, w.lakeside, 'Seen too')
    await ask(w.asha, w.lakeside, w.dev, 'When?', { needed_by: yesterday() })
    await enqueue('remind_questions', {}, { runAt: new Date(0) }); await drainJobs()
    expect(await listed(w.asha)).toEqual(expect.arrayContaining(['Dev Pillai: Commented on [Lakeside]', 'Dev Pillai: Has not answered your question on [Lakeside] yet']))
    expect(await listed(w.dev)).toContain('Asha Rao: Still waits for your answer on [Lakeside]')
  })

  test('assigned and shared, by whom, and never the record\'s name in what is stored', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    await makeTable(admin, { name: 'Bell Bin', title_column: 'title', columns: ['title'] })
    await grantRole(admin, { role: 'Bell Bin Reader', table: 'Bell Bin', can_read: true })
    await grantRole(admin, { role: 'Bell Bin Reader', table: 'ToDo', can_create: true })
    const lakshmi = await createUser({ fullName: 'Lakshmi Iyer', roles: ['Bell Bin Reader'] })
    const { row_id } = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Bell Bin', row: { title: 'Blue bin' } })
    await lakshmi.post('/api/assign', { table: 'Bell Bin', row_id, assign_to: lakshmi.user })
    await lakshmi.post('/api/shares', { table: 'Bell Bin', row_id, person: w.meena.user, may: 'view' })
    expect(await listed(lakshmi)).toEqual(['Lakshmi Iyer: Assigned [Blue bin] to you'])
    expect(await listed(w.meena)).toEqual(['Lakshmi Iyer: Shared [Blue bin] with you'])
    expect((await sql`select subject from notification_log order by subject`).map((n) => n.subject)).toEqual(['Lakshmi Iyer assigned a record to you', 'Lakshmi Iyer shared a record with you'])
  })

  test('a notice from before this keeps its words, and hides them once its record is closed to the reader', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    await sql`insert into notification_log ${sql([{ row_id: 'old-open', record: w.racks.row_id }, { row_id: 'old-gone', record: 'gone' }].map(({ row_id, record }) => ({
      row_id, for_user: w.ravi.user, subject: `Asha Rao assigned you ${ORDER} ${record}`, ref_table: ORDER, ref_name: record, created_by: w.asha.user })) as never)}`
    expect((await listed(w.ravi)).sort()).toEqual(['Featherbase: About a record you can no longer open', `Featherbase: Asha Rao assigned you ${ORDER} ${w.racks.row_id} | [Racks]`])
  })
})

describe('notices from before', () => {
  test('a newcomer who named someone still says so, who they are, and whom they told', async ({ admin, createUser }) => {
    const [ravi, meera] = [await createUser({ roles: [] }), await createUser({ fullName: 'Meera New', roles: [] })]
    await sql`insert into introduction ${sql({ row_id: 'intro', person: meera.user, they_are: 'Consultant', what_they_do: 'Tills' } as never)}`
    await sql`insert into notification_log ${sql({ row_id: 'was', created_by: meera.user, for_user: ravi.user, ref_table: 'Person', ref_name: meera.user,
      subject: 'Named you when asking for an account: Meera New · Consultant, Tills at Outside Example' } as never)}`
    await sql.unsafe(await readFile(resolve(import.meta.dirname, '../migrations/0232_notice_parts.sql'), 'utf8'))
    expect(await listed(ravi)).toEqual(['Meera New: Named you when asking for an account | Consultant, Tills at Outside Example'])
    expect((await introductionOf(meera.user!, admin.user!))!.told.map((t) => t.id)).toEqual([ravi.user])
  })
})

describe('the list', () => {
  test('is newest first, a page at a time, and says whether there are earlier ones', async ({ createUser }) => {
    const ravi = await createUser({ roles: [] })
    await sql`insert into notification_log ${sql(Array.from({ length: 60 }, (_, i) => ({ row_id: `n${i}`, for_user: ravi.user, subject: `Number ${i}`, created_at: new Date(Date.UTC(2026, 0, 1, 0, i)) })) as never)}`
    const first = await ravi.get<{ notices: { words: string[] }[]; earlier: boolean; unread: number }>('/api/notices')
    expect(first).toMatchObject({ earlier: true, unread: 60 })
    expect(first.notices.map((n) => n.words[0])).toEqual(Array.from({ length: 50 }, (_, i) => `Number ${59 - i}`))
    expect(await ravi.get('/api/notices?limit=5')).toMatchObject({ earlier: true, notices: { length: 5 } })
    expect(await ravi.get('/api/notices?limit=100')).toMatchObject({ earlier: false, notices: { length: 60 } })
  })

  test('someone who may open nothing but an app has a list and a number too', async ({ admin, createUser }) => {
    const { ravi } = await shiftsWorld(admin, createUser)
    await runDailyJobs()
    expect(await unread(ravi)).toBe(1)
  })
})

describe('what an app names', () => {
  test('access given is to the app, by its title, even where a row of its sidebar is its first page', async ({ admin }) => {
    expect(await discoverPackages([resolve(import.meta.dirname, '../../..', 'test-apps/errands')])).toEqual([])
    await admin.post('/api/install_app', { name: 'errands' })
    await writeNotices([{ to: admin.user!, by: 'Administrator', from: null, kind: 'Access Given', app: 'errands', page: '/errands/' }])
    expect(await listed(admin)).toEqual(['Featherbase: You can now open [Errands].'])
  })

  test('a person who can\'t open the app reads its page\'s name with nothing to open', async ({ admin, createUser }) => {
    await shiftsWorld(admin, createUser)
    const outsider = await createUser({ roles: [] })
    await runDailyJobs()
    expect((await notices(outsider)).map((n) => n.link)).toEqual([{ page: { label: 'My Day', href: null } }])
  })

  test('once the record is closed to them, the app\'s own words stay and its second line goes', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    await writeNotices([{ to: w.ravi.user!, by: w.asha.user!, kind: 'App', subject: 'Approved your order', more: 'For Lakeside', record: w.racks, app: 'shifts' }])
    expect(await listed(w.ravi)).toEqual(['Asha Rao: Approved your order | For Lakeside | [Racks]'])
    await loseAccess(w.ravi)
    expect(await listed(w.ravi)).toEqual(['Asha Rao: Approved your order | You can no longer open the record it is about.'])
  })

  test('its record is still named to a page loaded before the app was upgraded, and is not called closed while the app is off', async ({ admin, createUser }) => {
    const { asha, ravi, swap } = await shiftsWorld(admin, createUser)
    await approve(asha, { swap })
    await sql`update installed_app set migration_ledger = '[{"id":"one"}]' where name = 'shifts'`
    const old = await sandboxRequest('/api/notices', { headers: { Authorization: `Bearer ${ravi.token}`, 'X-Featherbase-App-Version': 'shifts@0.0.0' } })
    expect(((await old.json()) as Notices).notices.map(read)).toEqual(['Asha Rao: Approved your swap | See you on Friday. | [Friday, 10 am to 12 noon]'])
    await switchOff(admin, 'shifts')
    expect(await listed(ravi)).toEqual(['Asha Rao: Approved your swap'])
  })

  test('a page of the Admin is a link only for someone who may open it', async ({ createUser }) => {
    const manager = await createUser({ roles: ['System Manager'] })
    await writeNotices([{ to: manager.user!, by: 'Administrator', kind: 'Access Asked', app: 'featherbase', page: '/featherbase/admin/waiting-for-access' }])
    const link = async () => (await notices(manager))[0]!.link
    expect(await link()).toEqual({ page: { label: 'Waiting for access', href: '/featherbase/admin/waiting-for-access' } })
    await sql`delete from has_role where parent = ${manager.user!}`
    expect(await link()).toEqual({ page: { label: 'Waiting for access', href: null } })
  })

  test('removing the app leaves its notices, which no longer name it', async ({ admin, createUser }) => {
    const { ravi } = await shiftsWorld(admin, createUser)
    await runDailyJobs()
    await writeNotices([{ to: ravi.user!, by: 'Administrator', from: null, kind: 'Access Given', app: 'shifts', page: '/shifts/' }])
    await switchOff(admin, 'shifts')
    expect((await preview(admin, 'shifts')).blockers).toEqual([])
    await remove(admin, 'shifts')
    expect((await listed(ravi)).sort()).toEqual(['An app that was removed: Nothing running since 9:00 am | Start something, or log the time.', 'Featherbase: You can now open an app that was removed.'])
    expect(await sql`select 1 from notification_log n where n::text like '%shifts%'`).toEqual([])
  })
})

test('the live event waits for whatever the notice is saved with, and says nothing of it', async ({ createUser }) => {
  const ravi = await createUser({ roles: [] })
  const heard: unknown[] = []
  const stop = onEvent((e) => { if (e.channel === `user:${ravi.user}`) heard.push([e.event, e.payload]) })
  await actionTransaction(async () => {
    await writeNotices([{ to: ravi.user!, by: 'Administrator', from: null, kind: 'App', subject: 'Later' }])
    expect(heard).toEqual([])
  })
  stop()
  expect(heard).toEqual([['notification', undefined]])
})

test('the live event goes out once the notice is there to count', async ({ admin, createUser }) => {
  const { ravi, swap } = await shiftsWorld(admin, createUser)
  const counted: Promise<number>[] = []
  const stop = onEvent((e) => { if (e.channel === `user:${ravi.user}` && e.event === 'notification') counted.push(sql`select count(*)::int as n from notification_log where for_user = ${ravi.user!}`.then(([r]) => Number(r!.n))) })
  await admin.post('/api/assign', { table: 'shifts.swap', row_id: swap, assign_to: ravi.user })
  await runDailyJobs()
  stop()
  expect(await Promise.all(counted)).toEqual([1, 2])
  expect(read((await notices(ravi)).find((n) => 'record' in (n.link ?? {}))!)).toContain('Assigned [Friday, 10 am to 12 noon] to you')
})
