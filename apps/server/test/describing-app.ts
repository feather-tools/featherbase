import { resolve } from 'node:path'
import { appendFile, cp, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { discoverPackages } from '../src/runtime-packages'
import { forgetRecentAnswers } from '../src/person-standing'

const BAR_PROOF = resolve('../..', 'test-apps/fixtures/bar-proof')

/** What a test makes the app that describes people say (`people.describe`, #1267), and how long it takes. What it said before is forgotten. */
export const said = () => {
  forgetRecentAnswers()
  return ((globalThis as unknown as { __people1345?: { answer?: (persons: string[]) => unknown; delay?: number } }).__people1345 ??= {})
}

/** bar-proof that says who people are: its read answers what the test sets, after its delay. Its folder, for the test to remove. `beside`: the folders of apps found with it, not installed. */
export async function describingApp(admin: TestClient, beside: string[] = []): Promise<string> {
  const directory = await mkdtemp(resolve('test/.describing-app-'))
  await cp(BAR_PROOF, directory, { recursive: true })
  const file = resolve(directory, 'featherbase.json')
  const manifest = JSON.parse(await readFile(file, 'utf8'))
  manifest.reads.operations = { ...manifest.reads.operations, describe: { policy: { kind: 'table' }, authorization: { kind: 'generic' } } }
  manifest.people = { describe: 'describe' }
  await writeFile(file, JSON.stringify(manifest))
  await appendFile(resolve(directory, 'server.mjs'), `
const told = (globalThis.__people1345 ??= {})
reads.describe = async ({ payload }) => {
  if (told.delay) await new Promise((done) => setTimeout(done, told.delay))
  return told.answer ? told.answer(payload.persons) : payload.persons.map((person) => ({ person, status: 'none' }))
}
`)
  expect(await discoverPackages([directory, ...beside])).toEqual([])
  await admin.post('/api/install_app', { name: 'barproof' })
  return directory
}
