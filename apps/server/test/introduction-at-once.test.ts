// #2005: several requests that let the same person in at the same moment. Each writes what the person said about
// themselves onto their Person; all but the first found the Person changed under them and were refused with
// "has been modified after you loaded it", so a read that lists who is waiting answered 409.
import { expect } from 'vitest'
import { committedTest } from './pg-test-shared'
import { makePerson } from './fixtures'
import { acceptIntroduction, introduce } from '../src/introductions'
import { sql } from '../src/db'

committedTest('ten requests that let the same person in at once all pass, and what they said is on their Person once', async () => {
  const person = await makePerson({ full_name: 'Vera Vendor', email: 'vera.vendor@example.test' })
  await introduce(person, { they_are: 'Vendor', what_they_do: 'Sells bolts', company: 'Made-up Bolts' })
  const answers = await Promise.all(Array.from({ length: 10 }, () => acceptIntroduction(person, 'Administrator').then(() => 'passed', (error: Error) => error.message)))
  expect(answers).toEqual(Array.from({ length: 10 }, () => 'passed'))
  const [row] = await sql`select external_label, external_position, external_company from person where row_id = ${person}`
  expect(row).toEqual({ external_label: 'Vendor', external_position: 'Sells bolts', external_company: 'Made-up Bolts' })
}, 30_000)
