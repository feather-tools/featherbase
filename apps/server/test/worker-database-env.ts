// Vitest setupFile: points this worker at its own database (worker-databases.ts)
// before anything loads src/config, and so do the processes its tests start.
import { inject } from 'vitest'
import { workerDatabase } from './worker-databases'

const databases = inject('workerDatabases')
if (databases) process.env.DATABASE_URL = await workerDatabase(databases, process.env.VITEST_POOL_ID!)
