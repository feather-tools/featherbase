export const SITES_FOLDER: 'sites'
export const SITE_KEYS: readonly string[]
export class SiteFileError extends Error {}
export interface Site {
  packages: string[]
  settings: Record<string, unknown>
  environments?: Record<string, { settings?: Record<string, unknown> }>
  madeUpData?: string
}
export function siteFile(repository: string, site: string): string
export function sitesIn(repository: string): string[]
export function formerLayout(repository: string): string | undefined
export function readSite(file: string): Site
export function siteSettings(site: Site): { settings: Record<string, unknown>; environments?: Site['environments'] }
export function filesRoot(file: string): string
export function referencedFile(file: string, name: string): string
export function referencedFileNames(value: unknown, out?: string[]): string[]
