#!/usr/bin/env node
// Used by apps/server/Dockerfile: builds a client instance's apps and lays out
// what its image holds, under the output folder:
//
//   instance-apps/<app>-<version>/        package.json, featherbase.json, dist
//   client-apps/<client>/sites/<site>.json  and each file its settings name
//
// Only the current version of each app: an upgrade moves from the installed
// record in the database, not from the old version's files (#1178).
//
// A client's apps may live in a repository of their own (#1538), its root
// holding what client-apps/<client>/ holds here: the package folders, sites/,
// and featherbase-repo.json, whose "name" must be the <client> named here.
// Then name that folder:
//
//   node <platform source>/tools/build-instance-apps.mjs <client>/<site> <output> --client-folder <folder>
//
// The repository is one install (#1625): npm ci at its root, from its one
// lockfile, which names the packed packages in its .featherbase/
// (tools/pack-app-packages.mjs), so its packages need nothing of the
// platform's install; each is then built where it is. An app the site lists from the platform itself
// ("platform:example-apps/tickets") is still built in the platform's source,
// which then needs its install. Either way, the site file is read by
// tools/site-file.mjs and its entries by tools/instance-apps.mjs, as local
// start and `featherbase validate` read them.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildApp, DevError, instanceInClientFolder, resolveInstance } from './dev.mjs'
import { filesRoot, readSite, referencedFile, referencedFileNames, SiteFileError, SITES_FOLDER } from './site-file.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** The shipped files of a built app, in its own versioned folder. */
export function copyShipped(appRoot, output) {
  const pkg = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8'))
  const manifestFile = pkg.featherbase ?? 'featherbase.json'
  const { name, version } = JSON.parse(readFileSync(join(appRoot, manifestFile), 'utf8'))
  const target = join(output, 'instance-apps', `${name}-${version}`)
  for (const file of ['package.json', manifestFile, 'dist'])
    cpSync(join(appRoot, file), join(target, file), { recursive: true })
  return { name, version, target }
}

/**
 * The site file, where the deploy reads it (client-apps/<client>/sites/<site>.json),
 * and each file its settings name, at the same place beside it. A file it
 * names that is not there stops the build.
 */
export function copySite(instance, output) {
  const file = instance.settingsFile
  const shipped = join(output, 'client-apps', instance.client)
  const where = `${SITES_FOLDER}/${instance.instance}.json`
  // A file's contents, never a link: a link's target is a path on the machine that built it.
  const copy = (from) => {
    const to = join(shipped, relative(filesRoot(file), from))
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to)
  }
  copy(file)
  for (const name of referencedFileNames(readSite(file))) {
    let from
    try { from = referencedFile(file, name) } catch (error) {
      if (error instanceof SiteFileError) throw new DevError(`${where} ${error.message}`)
      throw error
    }
    if (!existsSync(from)) throw new DevError(`${where} names ${name}, which does not exist (looked for ${from})`)
    copy(from)
  }
}

// Shared with local start, which finds a client folder the same way.
export { instanceInClientFolder }

async function main(argv) {
  const at = argv.indexOf('--client-folder')
  const clientFolder = at < 0 ? undefined : argv[at + 1]
  const [name, output] = argv.filter((arg, i) => !arg.startsWith('--') && (at < 0 || i !== at + 1))
  if (!name || !output || (at >= 0 && !clientFolder)) throw new DevError('usage: build-instance-apps.mjs <client>/<site> <output folder> [--client-folder <folder>]')
  const instance = clientFolder ? instanceInClientFolder(name, resolve(clientFolder)) : resolveInstance(name, root)
  mkdirSync(output, { recursive: true })
  for (const app of instance.apps) {
    buildApp(app, process.env)
    const { name: built, version } = copyShipped(app.root, output)
    console.log(`built ${built} ${version}`)
  }
  copySite(instance, output)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`!! ${error instanceof DevError ? error.message : error.stack ?? error}`)
    process.exit(1)
  })
}
