// #1669: a notice about a record of a connected database that has not answered yet: whether its reader may open the
// record is not known, so nothing of it is told, and it is not called closed to them.
// The answer must be late at one exact moment, which a real source can't be made to do, so the read of titles is pretended.
import { expect, vi } from 'vitest'
import { listed } from './bell-world'
import { test } from './pg-test'
import { writeNotices } from '../src/notices'

vi.mock('../src/row-titles', async (original) => ({ ...await original<object>(), rowTitlesWithin: async () => ({ titles: [], late: ['Far Order'] }) }))

test('names nothing of the record, and does not say it is closed', async ({ createUser }) => {
  const [ravi, asha] = [await createUser({ roles: [] }), await createUser({ fullName: 'Asha Rao', roles: [] })]
  const record = { table: 'Far Order', row_id: 'o-1' }
  await writeNotices([{ to: ravi.user!, by: asha.user!, kind: 'Closed', more: 'Found it on the bill', record }])
  await writeNotices([{ to: ravi.user!, by: asha.user!, kind: 'App', subject: 'Approved your order', more: 'For Lakeside', record, app: 'shifts' }])
  expect((await listed(ravi)).sort()).toEqual(['Asha Rao: Approved your order', 'Asha Rao: Closed a question to you on a record. No answer is needed.'])
})
