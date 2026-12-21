// Types of instance-apps.mjs, for apps/server/src/validate.ts.
export const PLATFORM_PREFIX: 'platform:'
export class InstanceAppError extends Error { entry: string; constructor(reason: string, entry: string) }
export interface EntryContext { root: string; platform: string; client?: string }
export interface ResolvedEntry { entry: string; folder: string; own: boolean; rewrite: string | undefined }
export function resolveEntry(entry: unknown, context: EntryContext): ResolvedEntry
export function resolveApp(entry: unknown, context: EntryContext): ResolvedEntry
export function rewriteNote(found: ResolvedEntry): string
export function clientNamedBy(apps: unknown[] | undefined): string | undefined
