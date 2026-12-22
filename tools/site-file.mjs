// One file per site (#1637, ADR 0031): `sites/<site>.json` in a repository of
// packages (client-apps/<client>/ inside the platform) holds what the site
// runs and how it is set up, with its environments inside:
//
//   {
//     "packages": ["todo", "platform:example-apps/tickets"],
//     "settings": { ... },                       every environment
//     "environments": {
//       "local": { "settings": { ... } },        only what differs
//       "dev": {}, "staging": {}, "production": {}
//     },
//     "madeUpData": "todo/scripts/seed-made-up.mts"
//   }
//
// Local start, the image build, `featherbase validate`, the deploy and
// `settings:apply` / `settings:export` all read it here. The packages are read
// when the site is built; the settings when it is applied, as before. How a
// package is named is tools/instance-apps.mjs's.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'

/** Where a repository keeps its sites. */
export const SITES_FOLDER = 'sites'

/** What a site file may hold. */
export const SITE_KEYS = ['packages', 'settings', 'environments', 'madeUpData']

/** A site file that cannot be read. Its message completes "sites/<site>.json …". */
export class SiteFileError extends Error {}

export const siteFile = (repository, site) => join(repository, SITES_FOLDER, `${site}.json`)

/** The sites a repository has: each sites/<site>.json, by name. */
export function sitesIn(repository) {
  const folder = join(repository, SITES_FOLDER)
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return []
  return readdirSync(folder).filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -'.json'.length)).sort()
}

/**
 * The layout before #1637, a folder per instance under instances/ with
 * instance.json and instance-settings.json: what to change, or undefined
 * when the repository does not use it. Both layouts are never read.
 */
export function formerLayout(repository) {
  const folder = join(repository, 'instances')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return undefined
  const names = readdirSync(folder).filter((name) => existsSync(join(folder, name, 'instance.json')) || existsSync(join(folder, name, 'instance-settings.json')))
  if (!names.length) return undefined
  return `${repository} keeps its sites the way it did before: a folder each under instances/ (${names.join(', ')}). `
    + `A site is now one file, ${SITES_FOLDER}/<site>.json: "packages" (instance.json's "apps"), then "settings" and "environments" `
    + `(instance-settings.json's, with "prod" named "production"), and "madeUpData" if it had one. `
    + `Move each folder into its file, put instance.md and the privacy notice in docs/, and remove instances/. See docs/GETTING-STARTED.md, "One file per site".`
}

/** A site file's parts. Every problem says what to write instead. */
export function readSite(file) {
  let site
  try { site = JSON.parse(readFileSync(file, 'utf8')) } catch (error) {
    throw new SiteFileError(error.code === 'ENOENT' ? 'does not exist' : `is not valid JSON: ${error.message}`)
  }
  if (!site || typeof site !== 'object' || Array.isArray(site)) throw new SiteFileError('is not a JSON object')
  for (const key of Object.keys(site)) {
    if (SITE_KEYS.includes(key)) continue
    if (key === 'apps') throw new SiteFileError('names its packages "apps": call the list "packages"')
    throw new SiteFileError(`has "${key}", which a site file does not hold. It holds ${SITE_KEYS.map((k) => `"${k}"`).join(', ')}`)
  }
  const { packages = [], settings = {}, environments, madeUpData } = site
  if (!Array.isArray(packages) || packages.some((entry) => typeof entry !== 'string')) throw new SiteFileError('has "packages" that is not a list of package folders, as in ["todo", "platform:example-apps/tickets"]')
  if (environments !== undefined) {
    if (!environments || typeof environments !== 'object' || Array.isArray(environments)) throw new SiteFileError('has "environments" that is not an object of environments, as in { "dev": { "settings": {} } }')
    if (Object.hasOwn(environments, 'prod')) throw new SiteFileError('names an environment "prod": it is called "production" now')
  }
  if (madeUpData !== undefined && typeof madeUpData !== 'string') throw new SiteFileError('has "madeUpData" that is not the path of a script')
  return { packages, settings, environments, madeUpData }
}

/** The part of a site that `settings:apply` applies: its settings and environments. */
export function siteSettings(site) {
  return { settings: site.settings, ...(site.environments === undefined ? {} : { environments: site.environments }) }
}

/**
 * The folder a settings value { "file": "<path>" } may read from, the path
 * taken from beside the site file: the repository holding sites/, so the
 * privacy notice can live in its docs/. A settings file kept anywhere else
 * reads only beside itself.
 */
export function filesRoot(file) {
  const folder = dirname(resolve(file))
  return basename(folder) === SITES_FOLDER ? dirname(folder) : folder
}

/** Where a { "file": name } value of `file` is, refused outside filesRoot (a link
 *  is followed first) and refused when it is not a file. A file not there yet
 *  is returned, for the caller to say so. */
export function referencedFile(file, name) {
  const root = filesRoot(file)
  const full = resolve(dirname(resolve(file)), name)
  // Links followed: the deepest part of the path that exists, then the rest as written.
  const real = (path) => (existsSync(path) ? realpathSync(path) : join(real(dirname(path)), basename(path)))
  const inside = relative(real(root), real(full))
  if (isAbsolute(name) || inside.startsWith('..') || isAbsolute(inside)) throw new SiteFileError(`names ${name}, which is outside its repository (${root})`)
  if (existsSync(full) && !statSync(full).isFile()) throw new SiteFileError(`names ${name}, which is not a file`)
  return full
}

/** Every { "file": name } value in a site's settings and environments, in order. */
export function referencedFileNames(value, out = []) {
  if (Array.isArray(value)) for (const item of value) referencedFileNames(item, out)
  else if (value && typeof value === 'object') {
    const keys = Object.keys(value)
    if (keys.length === 1 && keys[0] === 'file' && typeof value.file === 'string') out.push(value.file)
    else for (const item of Object.values(value)) referencedFileNames(item, out)
  }
  return out
}
