// How a site file (sites/<site>.json, tools/site-file.mjs) names its
// packages, and what a repository of packages is called, read the same way by local start (tools/dev.mjs), the image build
// (tools/build-instance-apps.mjs) and `featherbase validate`
// (apps/server/src/validate.ts). Plain Node, no dependencies: an image build
// copies this file alone beside dev.mjs.
//
// A repository of packages is the folder that holds sites/: a repository of
// its own, or client-apps/<name>/ inside the platform. An entry of a site
// file's "packages" is one of:
//
//   "todo"                          a folder of that repository
//   "platform:example-apps/tickets"  an app in the platform's source
//
// The repository's name picks the local database (featherbase_<name>_<instance>), the
// image's folder for the site file (client-apps/<name>/sites/<site>.json)
// and the label of local start's build folder. A repository of its own
// declares it in featherbase-repo.json at its root: { "name": "bisquared" }.
// Inside the platform the name is the folder's, client-apps/<name>/.
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, posix, relative, resolve, win32 } from 'node:path'

export const PLATFORM_PREFIX = 'platform:'
export const REPO_FILE = 'featherbase-repo.json'

/** A name safe as a folder and inside a database name: featherbase_<name>_<instance>. */
export const SAFE_NAME = /^[a-z][a-z0-9_]{0,39}$/

/** An entry that names nothing it may. `message` is the reason, to follow "lists <entry>, which". */
export class InstanceAppError extends Error {
  constructor(reason, entry) {
    super(reason)
    this.entry = entry
  }
}

/** A repository whose name cannot be read, or is not a safe name. */
export class RepoNameError extends Error {}

const outside = (base, folder) => {
  const path = relative(base, folder)
  return path === '..' || path.startsWith(`..${'/'}`) || path.startsWith(`..${'\\'}`) || isAbsolute(path)
}

/**
 * The name of the repository of apps at `folder`: the folder's own name inside
 * the platform's client-apps/, else the "name" its featherbase-repo.json
 * declares. Throws RepoNameError when there is none, or it is not a safe name.
 */
export function repoNameOf(folder, platform) {
  const here = resolve(folder)
  const file = join(here, REPO_FILE)
  const inPlatform = Boolean(platform) && dirname(here) === join(resolve(platform), 'client-apps')
  const suggested = basename(here).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '') || 'acme'
  const example = `{ "name": "${suggested}" }`
  let declared
  if (existsSync(file)) {
    try { declared = JSON.parse(readFileSync(file, 'utf8')).name } catch (error) {
      throw new RepoNameError(`${file} is not valid JSON (${error.message}). It names the repository, as in ${example}`)
    }
    if (typeof declared !== 'string' || !declared)
      throw new RepoNameError(`${file} declares no "name". It names the repository, as in ${example}`)
  }
  const name = inPlatform ? basename(here) : declared
  if (name === undefined)
    throw new RepoNameError(`${here} has no ${REPO_FILE}. Add one at its root naming the repository, as in ${example}`)
  if (inPlatform && declared !== undefined && declared !== name)
    throw new RepoNameError(`${file} names the repository "${declared}", but it is kept here as client-apps/${name}/`)
  if (!SAFE_NAME.test(name))
    throw new RepoNameError(`${inPlatform ? `client-apps/${name}/` : file} names the repository "${name}". A name is lowercase letters, digits and _, starting with a letter, at most 40 long: it is part of the database name featherbase_<name>_<instance>`)
  return name
}

/**
 * Where one entry of a site file's "packages" points. `root` is the repository's
 * folder (the one holding sites/), `platform` the platform's source.
 *
 * Returns `{ entry, folder, own }`: `own` when the folder is the repository's.
 * Throws InstanceAppError for an entry that names nothing it may: an absolute
 * path, a path out of its folder. The folder need not exist: resolveApp checks
 * it is an app.
 */
export function resolveEntry(entry, { root, platform }) {
  const text = String(entry)
  const inPlatform = text.startsWith(PLATFORM_PREFIX)
  const path = inPlatform ? text.slice(PLATFORM_PREFIX.length) : text
  const refuse = (reason) => { throw new InstanceAppError(reason, text) }
  if (!path.trim()) refuse('names no folder')
  if (isAbsolute(path) || posix.isAbsolute(path) || win32.isAbsolute(path))
    refuse(`is an absolute path. Name a folder of the repository, as in "todo", or an app of the platform, as in "platform:example-apps/tickets"`)
  const parts = path.split(/[\\/]/).filter((part) => part && part !== '.')
  const base = inPlatform ? platform : root
  const folder = join(base, ...parts)
  if (outside(base, folder))
    refuse(inPlatform
      ? `leaves the platform's source (${platform})`
      : `leaves the repository's folder (${root}). An app of the platform is named "platform:<path>"`)
  return { entry: text, folder, own: !inPlatform }
}

/**
 * What to write instead, for an entry that names nothing in the repository but
 * reads as an address in a platform checkout, the form entries had before
 * (#1616): "client-apps/<name>/todo" is the repository's "todo";
 * "example-apps/tickets", when the platform has it, is
 * "platform:example-apps/tickets". `has(folder)` says the platform has it.
 */
export function hintFor(entry, { platform }, has = existsSync) {
  const text = String(entry)
  if (text.startsWith(PLATFORM_PREFIX)) return ''
  const parts = text.split(/[\\/]/).filter((part) => part && part !== '.')
  const own = /^client-apps\/[^/]+\/(.+)$/.exec(parts.join('/'))?.[1]
  if (own) return `. A folder of the repository is named from its root: write "${own}"`
  const there = platform && join(platform, ...parts)
  if (there && !outside(platform, there) && has(there)) return `. The platform has it: write "${PLATFORM_PREFIX}${parts.join('/')}"`
  return ''
}

/** As resolveEntry, for an app: the folder must hold a featherbase.json. */
export function resolveApp(entry, context) {
  const found = resolveEntry(entry, context)
  const isApp = (folder) => existsSync(join(folder, 'featherbase.json'))
  if (!isApp(found.folder))
    throw new InstanceAppError(String(entry).startsWith(PLATFORM_PREFIX)
      ? `is not an app of the platform (no featherbase.json in ${found.folder})`
      : `has no featherbase.json (looked in ${found.folder})${hintFor(entry, context, isApp)}`, String(entry))
  return found
}
