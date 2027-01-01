import { availableParallelism } from 'node:os'

/**
 * How many test files the server and web suites run side by side (#1981). Half the cores: Postgres works as hard as the
 * test does. At most 6: each worker may hold some 20 connections, and a Postgres allows 100.
 */
export const testWorkers = (cores = availableParallelism()) => Math.max(1, Math.min(6, Math.floor(cores / 2)))
