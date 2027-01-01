// Import first, before anything that loads src/db: this file's tests are about a server's own twenty connections. Every
// other file has a pool of eight (worker-database-env.ts), which still lets two saves race.
//
// Such a file opens some thirty connections, so one runs at a time on a Postgres, whatever run it belongs to: the next
// waits here. The lock goes when this file's process does.
import postgres from 'postgres'
import { databaseUrl } from './worker-databases'

delete process.env.DATABASE_POOL_SIZE
await postgres(databaseUrl(process.env.DATABASE_URL!, 'postgres'), { max: 1, onnotice: () => {} })`select pg_advisory_lock(hashtext('featherbase-server-pool-size'))`
