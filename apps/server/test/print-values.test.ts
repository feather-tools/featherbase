// #1707: a printed value reads as the Admin shows it, in the PDF's page: in the plain layout, through a print
// format's columns and in a sub-table. `{{ raw.column }}` gives a template the value as stored. Made-up Tables.
import { expect } from 'vitest'
import { renderPrintHtml } from '../src/print'
import { createTable } from '../src/table-engine'
import { saveDoc } from '../src/document'
import { test } from './pg-test'

async function aBill() {
  await createTable({ name: 'Pv Bill Line', kind: 'sub_table', columns: [
    { column_name: 'item', column_type: 'Data', label: 'Item' },
    { column_name: 'price', column_type: 'Currency', label: 'Price' },
  ] })
  await createTable({ name: 'Pv Bill', id_pattern: 'prompt', columns: [
    { column_name: 'amount', column_type: 'Currency', label: 'Amount' },
    { column_name: 'rate', column_type: 'Float', label: 'Rate' },
    { column_name: 'quantity', column_type: 'Int', label: 'Quantity' },
    { column_name: 'due', column_type: 'Date', label: 'Due' },
    { column_name: 'sent_at', column_type: 'Datetime', label: 'Sent' },
    { column_name: 'stage', column_type: 'Choice', label: 'Stage', choices: 'open\nshut', choice_labels: { shut: 'Closed' } },
    { column_name: 'lines', column_type: 'Sub-table', label: 'Lines', row_table: 'Pv Bill Line' },
  ] })
  await saveDoc('Pv Bill', {
    row_id: 'bill-1', amount: 123456.5, rate: 0.125, quantity: 7, due: '2026-12-22', sent_at: '2026-12-22T04:30:00Z', stage: 'shut',
    lines: [{ item: 'Bolt', price: 4200 }],
  }, 'Administrator')
}

test('the plain layout prints amounts, decimals, dates, instants and choices as the Admin shows them', async () => {
  await aBill()
  const html = await renderPrintHtml('Pv Bill', 'bill-1', 'Administrator', 'standard', 'none')
  expect(html).toContain('<dt>Amount</dt><dd>₹1,23,456.50</dd>')
  expect(html).toContain('<dt>Rate</dt><dd>0.13</dd>')
  expect(html).toContain('<dt>Quantity</dt><dd>7</dd>')
  expect(html).toContain('<dt>Due</dt><dd>22-Dec-2026</dd>')
  expect(html).toContain('<dt>Sent</dt><dd>22-Dec-2026 10:00 IST</dd>')
  expect(html).toContain('<dt>Stage</dt><dd>Closed</dd>')
  expect(html).toContain('<td>Bolt</td><td>₹4,200.00</td>')
  expect(html).not.toContain('123456.5')
})

test("a print format's columns print as the Admin shows them; raw.<column> is the value as stored", async () => {
  await aBill()
  await saveDoc('Print Format', { row_id: 'Pv Bill Slip', ref_table: 'Pv Bill',
    template: '<p>{{ amount }}|{{ raw.amount }}|{{ due }}|{{ raw.due }}|{{ stage }}|{{ raw.stage }}|{{ raw.nothing }}</p>' }, 'Administrator')
  const html = await renderPrintHtml('Pv Bill', 'bill-1', 'Administrator', 'Pv Bill Slip', 'none')
  expect(html).toMatch(/<p>₹1,23,456\.50\|123456\.50*\|22-Dec-2026\|2026-12-22[^|]*\|Closed\|shut\|<\/p>/)
})
