import { availableParallelism } from 'node:os'

/**
 * How many test files the server and web suites run side by side (#1981). Half the cores: Postgres works as hard as the
 * test does. At most 6, because they share one Postgres, which allows 100 connections: a worker's
 * server opens at most 16 (apps/server/test/worker-database-env.ts) and mostly holds two to five.
 */
export const testWorkers = (cores = availableParallelism()) => Math.max(1, Math.min(6, Math.floor(cores / 2)))
