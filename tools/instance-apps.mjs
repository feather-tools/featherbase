// How an instance.json names its apps, read the same way by local start
// (tools/dev.mjs), the image build (tools/build-instance-apps.mjs) and
// `featherbase validate` (apps/server/src/validate.ts). Plain Node, no
// dependencies: an image build copies this file alone beside dev.mjs.
//
// An entry is one of:
//
//   "todo"                          a folder of the client's own folder: the
//                                   folder that holds instances/ (a client's
//                                   own repository, or client-apps/<client>/
//                                   inside the platform)
//   "platform:example-apps/tasker"  an app in the platform's source
//
// The older form, the app's address in a platform checkout, still resolves
// and is reported so it can be rewritten: "client-apps/<client>/todo" is the
// client's own "todo"; "example-apps/tasker", missing from the client's
// folder, is the platform's.
import { existsSync } from 'node:fs'
import { isAbsolute, join, posix, relative, win32 } from 'node:path'

export const PLATFORM_PREFIX = 'platform:'

/** An entry that names nothing it may. `message` is the reason, to follow "lists <entry>, which". */
export class InstanceAppError extends Error {
  constructor(reason, entry) {
    super(reason)
    this.entry = entry
  }
}

const outside = (base, folder) => {
  const path = relative(base, folder)
  return path === '..' || path.startsWith(`..${'/'}`) || path.startsWith(`..${'\\'}`) || isAbsolute(path)
}

/**
 * Where one instance.json entry points. `root` is the client's own folder,
 * `platform` the platform's source, `client` the client's name when it is
 * known (it reads the older `client-apps/<client>/…` form).
 *
 * Returns `{ entry, folder, own, rewrite }`: `own` when the folder is the
 * client's, `rewrite` the entry in the current form when it was written in
 * the older one. Throws InstanceAppError for an entry that names nothing it
 * may: an absolute path, a path out of its folder. The folder need not exist:
 * resolveApp checks it is an app.
 */
export function resolveEntry(entry, { root, platform, client }) {
  const text = String(entry)
  const inPlatform = text.startsWith(PLATFORM_PREFIX)
  const path = inPlatform ? text.slice(PLATFORM_PREFIX.length) : text
  const refuse = (reason) => { throw new InstanceAppError(reason, text) }
  if (!path.trim()) refuse('names no folder')
  if (isAbsolute(path) || posix.isAbsolute(path) || win32.isAbsolute(path))
    refuse(`is an absolute path. Name a folder of the client's folder, as in "todo", or an app of the platform, as in "platform:example-apps/tasker"`)
  const parts = path.split(/[\\/]/).filter((part) => part && part !== '.')
  const base = inPlatform ? platform : root
  const folder = join(base, ...parts)
  if (outside(base, folder))
    refuse(inPlatform
      ? `leaves the platform's source (${platform})`
      : `leaves the client's folder (${root}). An app of the platform is named "platform:<path>"`)
  if (inPlatform) return { entry: text, folder, own: false, rewrite: undefined }
  // The older form: the app's address in a platform checkout.
  const own = client && `client-apps/${client}/`
  const slashed = parts.join('/')
  if (own && slashed.startsWith(own)) {
    const rest = slashed.slice(own.length)
    return { entry: text, folder: join(root, ...rest.split('/')), own: true, rewrite: rest }
  }
  if (!existsSync(folder) && existsSync(join(platform, ...parts)) && !outside(platform, join(platform, ...parts)))
    return { entry: text, folder: join(platform, ...parts), own: false, rewrite: `${PLATFORM_PREFIX}${slashed}` }
  return { entry: text, folder, own: true, rewrite: undefined }
}

/** As resolveEntry, for an app: the folder must hold a featherbase.json. */
export function resolveApp(entry, context) {
  const found = resolveEntry(entry, context)
  if (!existsSync(join(found.folder, 'featherbase.json')))
    throw new InstanceAppError(String(entry).startsWith(PLATFORM_PREFIX)
      ? `is not an app of the platform (no featherbase.json in ${found.folder})`
      : `has no featherbase.json (looked in ${found.folder})`, String(entry))
  return found
}

/** What `featherbase validate` lists for an entry in the older form. */
export function rewriteNote(found) {
  return `instance.json names "${found.entry}" in the older form; write "${found.rewrite}"`
}

/**
 * The client a folder's instances belong to, read from older-form entries
 * (client-apps/<client>/…); undefined when none names one.
 */
export function clientNamedBy(apps) {
  for (const entry of apps ?? []) {
    const client = /^client-apps\/([^/]+)\//.exec(String(entry))?.[1]
    if (client) return client
  }
  return undefined
}
