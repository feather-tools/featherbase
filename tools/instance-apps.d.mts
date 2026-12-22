// Types of instance-apps.mjs, for apps/server/src/validate.ts.
export const PLATFORM_PREFIX: 'platform:'
export const REPO_FILE: 'featherbase-repo.json'
export const SAFE_NAME: RegExp
export class InstanceAppError extends Error { entry: string; constructor(reason: string, entry: string) }
export class RepoNameError extends Error {}
export interface EntryContext { root: string; platform: string }
export interface ResolvedEntry { entry: string; folder: string; own: boolean }
export function repoNameOf(folder: string, platform?: string): string
export function resolveEntry(entry: unknown, context: EntryContext): ResolvedEntry
export function hintFor(entry: unknown, context: Pick<EntryContext, 'platform'>, has?: (folder: string) => boolean): string
export function resolveApp(entry: unknown, context: EntryContext): ResolvedEntry
