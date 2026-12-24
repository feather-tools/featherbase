import { describe, expect, it } from 'vitest'
import { recordStatus } from '../src'

const col = (column_name: string, column_type = 'Data') => ({ column_name, column_type })

describe('recordStatus', () => {
  it.each([
    ['a status column', [col('title'), col('status', 'Choice')], { status: 'Closed' }, { status: 'Closed', finished: true }],
    ["an app's own state column", [col('ticket_state')], { ticket_state: 'Needs verification' }, { status: 'Needs verification', finished: false }],
    ['a status before a state, wherever it stands', [col('state'), col('task_status')], { state: 'Kerala', task_status: 'done' }, { status: 'done', finished: true }],
    ['the plain status before a more specific one', [col('payment_status'), col('status')], { payment_status: 'Completed', status: 'Open' }, { status: 'Open', finished: false }],
    ['a ticked done box', [col('is_done', 'Check')], { is_done: true }, { status: null, finished: true }],
    ['a done box not ticked', [col('done', 'Check')], { done: false }, { status: null, finished: false }],
    ['a yes/no column about something else', [col('urgent', 'Check')], { urgent: true }, { status: null, finished: false }],
    ['a link named status', [col('status', 'Reference')], { status: 'Closed' }, { status: null, finished: false }],
    ['an empty status', [col('status')], { status: '' }, { status: null, finished: false }],
    ['a status column with nothing in it yet', [col('status')], { status: null }, { status: null, finished: false }],
    ['no status', [col('title')], { title: 'Done' }, { status: null, finished: false }],
  ])('%s', (_name, columns, row, answer) => expect(recordStatus(columns, row)).toEqual(answer))
})
