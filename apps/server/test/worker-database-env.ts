// Vitest setupFile: points this worker at its own database and uploads folder (worker-databases.ts)
// before anything loads src/config, and so do the processes its tests start.
import { inject } from 'vitest'
import { workerDatabase, workerStorage } from './worker-databases'

const databases = inject('workerDatabases')
if (databases) {
  const worker = process.env.VITEST_POOL_ID!
  process.env.DATABASE_URL = await workerDatabase(databases, worker)
  process.env.FILE_STORAGE_DIR = workerStorage(databases, worker)
  // At most 16 connections a worker, not a server's 40: they all share one Postgres (tools/test-workers.mjs).
  process.env.DATABASE_POOL_SIZE = '8'
}
