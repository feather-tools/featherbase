// #1345: the words beside a person's name, the one place they are put together,
// so every surface reads alike. Made-up people.
import { describe, expect, test } from 'vitest'
import { ACTING_WORD, PERSON_STAMPS, actingTitle, needsEmail, personMeta, personLine, personName, personMetaText, sameCode } from '../src/person-label'
import { nameColumns, rowDisplayTitle } from '../src/row-title'

describe('personMeta', () => {
  test('code · role at place, each where known; with none of them, nothing: the name stands alone', () => {
    expect(personMetaText({ code: 'TN-1', role: 'Cashier', place: 'Hill Road' })).toBe('TN-1 · Cashier at Hill Road')
    expect(personMetaText({ role: 'Area Manager', place: 'North' })).toBe('Area Manager at North')
    expect(personMetaText({ code: 'TN-1' })).toBe('TN-1')
    expect(personMetaText({ email: 'a@example.test' })).toBe('')
    expect(personMeta(undefined)).toEqual([])
    expect(personMetaText(undefined)).toBe('')
  })

  test('the email is added where asked for, after the other words', () => {
    expect(personMetaText({ code: 'TN-1', email: 'a@example.test' }, { withEmail: true })).toBe('TN-1 · a@example.test')
    expect(personMetaText({ code: 'TN-1', email: 'a@example.test' })).toBe('TN-1')
    // The server says it of someone who reads as another person on the page does.
    expect(personMetaText({ code: 'TN-1', email: 'a@example.test', alike: true })).toBe('TN-1 · a@example.test')
  })

  test('while choosing, someone nothing else is known of reads by their email', () => {
    expect(personMetaText({ email: 'a@example.test' }, { choosing: true })).toBe('a@example.test')
    expect(personMetaText({ code: 'TN-1', email: 'a@example.test' }, { choosing: true })).toBe('TN-1')
  })

  test('Former Staff with the day they left and their code', () => {
    expect(personMetaText({ standing: 'left', left_on: '2026-03-12', code: '3990' })).toBe('Former Staff · left 12-Mar-2026 · 3990')
    expect(personMetaText({ standing: 'left', code: '3990' })).toBe('Former Staff · 3990')
    expect(personMeta({ standing: 'left', left_on: '2026-03-12' }).map((p) => p.kind)).toEqual(['standing', 'left'])
  })

  test('someone from outside reads their position at their company, then what they are, each where it is known', () => {
    expect(personMetaText({ standing: 'consultant', email: 'kavya@example.test' })).toBe('Consultant')
    expect(personMetaText({ standing: 'group-company', role: 'Managing Director', place: 'Lakeside Fashions' })).toBe('Managing Director at Lakeside Fashions · Group Company')
    expect(personMetaText({ standing: 'vendor', code: 'X-1', place: 'Made-up Mills' })).toBe('Made-up Mills · Vendor')
    expect(personMetaText({ standing: 'external', role: 'Tailor', email: 'nila@example.test' })).toBe('Tailor')
    expect(personMetaText({ standing: 'external', email: 'nila@example.test' })).toBe('External')
    expect(personMetaText({ standing: 'external', email: 'nila@example.test' }, { withEmail: true })).toBe('External · nila@example.test')
  })

  test('a place with its short code and its town, each only where it says more than the name', () => {
    const at = (more: object) => personMetaText({ role: 'Staff', place: 'Lakeside', ...more })
    expect(at({ place_code: 'LKS', town: 'Kochi' })).toBe('Staff at Lakeside (LKS), Kochi')
    expect(at({ town: 'Kochi' })).toBe('Staff at Lakeside, Kochi')
    // Letters inside a word are not the word.
    expect(at({ place_code: 'LAK' })).toBe('Staff at Lakeside (LAK)')
    expect(personMetaText({ place: 'Kochi Warehouse', place_code: 'KOCHI', town: 'Kochi' })).toBe('Kochi Warehouse')
    expect(personMetaText({ place_code: 'LKS', town: 'Kochi' })).toBe('')
  })

  test('someone on the staff with no role known reads as code · place', () => {
    expect(personMetaText({ standing: 'current', code: 'TN-1', place: 'Hill Road' })).toBe('TN-1 · Hill Road')
  })
})

describe('personLine', () => {
  test('the name, then the words beside it, then what found them where the line does not say it', () => {
    const arun = { code: 'KL-RR-0001', role: 'Staff', place: 'Lakeside', email: 'arun@example.test' }
    expect(personLine('Arun Prakash', arun)).toBe('Arun Prakash · KL-RR-0001 · Staff at Lakeside')
    expect(personLine('Arun Prakash', undefined)).toBe('Arun Prakash')
    expect(personLine('', { email: 'a@example.test' })).toBe('a@example.test')
    expect(personLine('', undefined)).toBe('(no name)')
    expect(personLine('Arun Prakash', arun, { withEmail: true, also: '@arun' })).toBe('Arun Prakash · KL-RR-0001 · Staff at Lakeside · arun@example.test · @arun')
  })
  test('a code that found them is not said twice, with or without its prefix', () => {
    expect(personLine('Arun Prakash', { code: 'KL-RR-0001' }, { also: 'RR-0001' })).toBe('Arun Prakash · KL-RR-0001')
    expect(personLine('Arun Prakash', { code: 'KL-RR-0001' }, { also: 'RR-0002' })).toBe('Arun Prakash · KL-RR-0001 · RR-0002')
  })
})

describe('needsEmail', () => {
  test('only people who would read exactly the same need their email', () => {
    const a = { title: 'Ravi', person: { role: 'Cashier', email: 'a@example.test' } }
    const b = { title: 'Ravi', person: { role: 'Cashier', email: 'b@example.test' } }
    const c = { title: 'Ravi', person: { code: 'TN-3' } }
    const d = { title: 'Ravi' }
    expect([...needsEmail([a, b, c, d])]).toEqual([a, b])
    const [e, f] = [{ title: 'Anu', person: { email: 'e@example.test' } }, { title: 'anu', person: { email: 'f@example.test' } }]
    expect([...needsEmail([e, a, f])]).toEqual([e, f])
  })
})

// #1496: the Act as mark's words, the same on every screen.
describe('the Act as mark', () => {
  test('reads "(acting)" after the tester, and says on hover whose change it counts as', () => {
    expect(ACTING_WORD).toBe('(acting)')
    expect(actingTitle('Ravi Tester', 'Asha R')).toBe('Ravi Tester made this change while acting as Asha R. It counts as theirs.')
  })
  test('names the person stamps every Table has', () => {
    expect(PERSON_STAMPS).toEqual(['created_by', 'updated_by', 'retired_by'])
  })
})

describe('sameCode', () => {
  test('one code with and without its prefix is one code; two that only end alike are not', () => {
    expect(sameCode('KL-RR-0001', 'rr-0001')).toBe(true)
    expect(sameCode('RR-0001', 'RR-0001')).toBe(true)
    expect(sameCode('RR-0001', '1')).toBe(false)
    expect(sameCode('AB12', '12')).toBe(false)
    expect(sameCode('RR-0001', '')).toBe(false)
  })
})

// #1813: the one place a Display Name and a Full Name become a name.
describe('personName', () => {
  test('the Display Name, then the Full Name in brackets; said once where they are the same or one is missing', () => {
    expect(personName('Ashalatha Menon', 'Asha')).toBe('Asha (Ashalatha Menon)')
    expect(personName(' Ashalatha Menon ', null)).toBe('Ashalatha Menon')
    expect(personName('Ashalatha Menon', '  ')).toBe('Ashalatha Menon')
    expect(personName('Dev Pillai', 'dev  pillai')).toBe('Dev Pillai')
    expect(personName(null, 'Asha')).toBe('Asha')
    expect(personName(undefined, undefined)).toBe('')
  })
  test('a Person row is titled by it', () => {
    const meta = { name: 'Person', title_column: 'full_name', columns: [{ column_name: 'full_name', column_type: 'Data' }, { column_name: 'display_name', column_type: 'Data' }] }
    expect(rowDisplayTitle(meta, { full_name: 'Ashalatha Menon', display_name: 'Asha' }, 'psn_1')).toBe('Asha (Ashalatha Menon)')
    expect(rowDisplayTitle({ ...meta, name: 'Store' }, { full_name: 'Ashalatha Menon', display_name: 'Asha' }, 's1')).toBe('Ashalatha Menon')
    expect(nameColumns(meta)).toEqual(['full_name', 'display_name'])
    expect(nameColumns({ ...meta, name: 'Store' })).toEqual(['full_name'])
    expect(nameColumns({ name: 'Store', title_column: 'row_id' })).toEqual([])
  })
})
