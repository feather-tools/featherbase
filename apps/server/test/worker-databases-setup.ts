// Vitest globalSetup for a suite whose workers have a database each
// (worker-databases.ts). The opt-in committed-write proofs and the apps' own
// platform tests run on the one database they name instead: global-setup.ts.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import type { TestProject } from 'vitest/node'
import { config } from '../src/config'
import { assertDatabaseEnvironment } from '../src/db-environment'
import { sql } from '../src/db'
import { dropLeftovers, dropWorkerDatabases, namesFor, prepareTemplate, type WorkerDatabases } from './worker-databases'

declare module 'vitest' {
  export interface ProvidedContext { workerDatabases?: WorkerDatabases }
}

/** In a process of its own: the migrator's connection is fixed when src/db is first loaded. */
function migrate(url: string): void {
  console.log('test databases: building the template')
  try {
    execFileSync(process.execPath, ['--import', 'tsx', 'src/migrate.ts'], {
      cwd: join(import.meta.dirname, '..'), stdio: 'pipe', encoding: 'utf8',
      // The mock Google provider the suites use: migration 0003 turns Google on only when it can work.
      env: { ...process.env, DATABASE_URL: url, NODE_ENV: 'test', FEATHERBASE_ENV: 'test', ALLOW_MOCK_OAUTH: '1' },
    })
  } catch (error) {
    const { stdout, stderr } = error as { stdout: string; stderr: string }
    throw new Error(`The migrations did not apply to ${new URL(url).pathname.slice(1)}:\n${stdout}${stderr}`)
  }
}

/** A database that isn't a test's says DATABASE_URL is not what was meant. One that isn't there says nothing. */
async function assertTestDatabase(): Promise<void> {
  try { await assertDatabaseEnvironment() }
  catch (error) { if ((error as { code?: string }).code !== '3D000') throw error }
  finally { await sql.end({ timeout: 5 }) }
}

export default async function setup(project: TestProject) {
  await assertTestDatabase()
  const databases = namesFor(config.databaseUrl)
  await dropLeftovers(databases)
  await prepareTemplate(databases, async (url) => migrate(url))
  project.provide('workerDatabases', databases)
  return () => dropWorkerDatabases(databases)
}
