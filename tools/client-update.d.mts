import type { MigrationNote } from './migration-notes.mjs'
export interface Failure { app: string; tests: number; failed: number; names: string[] }
export type Built = { passed: true } | { passed: false; failures: Failure[]; tail: string }
export type DatabaseChange = { file: string } & (MigrationNote | { changes: null; undo: false; why: null })
export interface Update { base: string; from: string; to: string; built: Built; wentBack?: boolean; database: DatabaseChange[]; news: { titles: string[]; unseen: number } }
export type Result = Update | { base: string; from: string; to: null; trouble?: string }
type Gh = (...args: string[]) => string
export const BRANCH: string
export const DEPLOY_LABEL: string
export function pinOf(dockerfile: string): string
export function plainTitle(text: string): string
export function whatFailed(log: string): { failures: Failure[]; tail: string }
export function message(update: Omit<Update, 'base'>): { title: string; body: string }
export function prepare(options: { client: string; platform: string; out: string; tip?: string; isPublished?: (sha: string) => boolean | Promise<boolean>; pack?: (client: string, source: string, out: string) => void; build?: (client: string, out: string) => Built }): Promise<Result>
export function deliver(options: { client: string; out: string; ask: string; login: string; branch?: string; deployBranch?: string; checks?: string; gh?: Gh }): Promise<{ decision: string; sent: string | null }>
export function watch(options: { sha: string; login: string; deployBranch?: string; gh?: Gh; wait?: (seconds: number) => Promise<void>; minutes?: number }): Promise<string>
export function buildSites(client: string, out: string): Built
