#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DevError, instanceEnvironment, main as start, prepareInstance, resetInstance, resolveInstance } from './dev.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const groups = {
  database: ['migrate', 'migrate:rehearse', 'seed', 'create-table'],
  people: ['create-person', 'set-password', 'create-service-account', 'issue-token', 'list-tokens', 'revoke-token'],
  apps: ['install-app', 'repin-apps', 'seed-pack'],
  settings: ['settings:set', 'settings:apply', 'settings:export', 'settings:variables', 'settings:compare'],
  operations: ['boot-check', 'mail:test', 'leavers:check', 'console'],
}
const makers = {
  'make:app': { usage: 'make:app <name> [--title <title>] [--table <name> [column…]]', does: 'A new app in a folder of that name, ready to install, with its first Table.',
    more: 'Run it in the folder that holds your apps. What such a folder needs once (its\npackage.json, a site, a note for your agent) is made too, where it is missing.' },
  'make:table': { usage: 'make:table <name> [column…]', does: 'A Table, and the grant that lets the app\'s first role work in it.' },
  'make:column': { usage: 'make:column <table> <column…>', does: 'One or more columns on a Table the app has.' },
  'make:page': { usage: 'make:page [--table <name>]', does: 'The app\'s own page: a list of a Table, in the platform\'s bar and sidebar.' },
  'make:action': { usage: 'make:action <name> [--table <name>]', does: 'An action: what a person does through the app.' },
  'make:read': { usage: 'make:read <name> [--table <name>]', does: 'A read: a question the app answers.' },
  'make:step': { usage: 'make:step <what_changed>', does: 'The next version and its upgrade step, for a declaration you changed by hand.',
    more: 'The step is empty. A change to a Table also needs the step\'s operations:\nfeatherbase doctor says when they are missing, and which operations there are.' },
}
const help = {
  root: `Featherbase — your local platform

  setup   Prepare the platform database; safe to repeat.
          featherbase setup
  start   Start the API and web app; Ctrl-C stops them.
          featherbase start
  health  Report readiness, optional setup and operational faults.
          featherbase health [--json]
  reset   Start clean: preview deletion; --yes confirms it.
          featherbase reset [<client>/<site>] [--yes]
  validate  Check apps and sites from their files: no database.
          featherbase validate [path…] [--since <commit>] [--json]
  make:…  Make an app, or add a part to one. No database.
          featherbase make --help
  doctor  Say whether an app is ready: checks, versions, types, tests.
          featherbase doctor [path…] [--quick] [--json]

Start here: setup, then start, then sign in as Administrator / admin (local development only).
Next: featherbase <command> --help
Advanced administration: featherbase advanced --help
Not registered? From the checkout use pnpm featherbase <command> instead.`,
  setup: `featherbase setup
Prepare only the local platform database. No apps are built or installed.
Repeat safely: existing data and installed apps remain. Uses DATABASE_URL from
the environment or .env.local; default database: featherbase on local Postgres.
Next: featherbase start`,
  start: `featherbase start [<client>/<site>] [--check] [--made-up-data] [--environment <name>] [--client-folder <folder>] [--choose]
Start Featherbase with reload. No site name means platform only: no app builds
or installs. Existing installed apps remain. Ctrl-C stops the API and web app.
A named site (its file, sites/<site>.json) builds/installs its packages; every
start then checks that each is installed and its page serves, and says if not.
--check verifies startup then stops. --environment picks which of the site
file's environments to apply (default: local).
From a client's own repository (its root holds sites/), no name is needed:
its only site, or the one chosen there before, or one you pick then (kept
for next time; --choose picks again). --client-folder <folder> names such a
repository from elsewhere. The repository is one install: npm ci at its root
(once, when its lockfile changed), then each package is built where it is.
Next: open the printed sign-in address, or run featherbase health.`,
  health: `featherbase health [--json]
Read the same server-owned checks used by the browser; no changes or prompts.
Exit 0 means ready to explore; exit 1 means an operational fault or required setup.
Uses the same DATABASE_URL / .env.local selection as setup and start.
Next: follow each finding's next action, then run featherbase health again.`,
  reset: `featherbase reset [<client>/<site>] [--client-folder <folder>] [--yes]
Start clean: remove only the selected local development database and isolated
uploads. Without --yes, describe the target and file count, change nothing and
exit 1. Stop connected servers first; reset never kills them or runs setup.
Refuses remote targets, non-development database stamps and custom/shared storage.
Legacy shared uploads are never deleted. Uses setup/start's DATABASE_URL selection.
Next: featherbase setup`,
  validate: `featherbase validate [path…] [--since <commit>] [--json]
Check every app (package.json + featherbase.json) and site (sites/<site>.json)
under the paths, from their files alone: no database, no browser, no app code.
Each app is read as install reads it, so its upgrade steps replay to its
declaration. Each site's apps, settings and linked Tables are checked,
and what one app says of another. What the files cannot settle is listed.
Not checked, because it needs the app built: the handlers its server module
exports, that module's platform version, and its client folder.
--since <commit> also lists what changed since then that needs an owner: grants
and other access declarations, steps that destroy data, ways of signing in.
--json prints the report for a program. No path means the current folder.
Exit 0 means valid, also when something needs an owner; exit 1 means errors.`,
  doctor: `featherbase doctor [path…] [--quick] [--since <commit>] [--json]
Say whether the apps under the paths are ready: everything to pass before the
work is done, in one command. It runs featherbase validate, compares each app's
version and upgrade steps with the main branch, then runs each app's own
"typecheck" and "test" scripts. Each finding says what to do next.
--quick leaves out the tests, which need a database. --since <commit> measures
from that commit, not the main branch. --json prints the report for a program.
No path means the current folder. Exit 0 means ready; exit 1 means not.`,
  make: `featherbase make:<what> …
Make an app, or add a part to one: its declaration, its code and a test.
Nothing is overwritten, and nothing is changed when the result would not be valid.

${Object.values(makers).map(({ usage, does }) => `  featherbase ${usage}\n      ${does}`).join('\n')}

A column is <name>:<Type>, then its choices or its Table, then "required":
  title:Data:required   stage:Choice:New,Done   taken_by:Reference:Person
Run in the app's folder, or name it with --app <folder>. --json prints what was
done for a program. Next: featherbase doctor`,
}
for (const [what, { usage, does, more }] of Object.entries(makers))
  help[what] = `featherbase ${usage}\n${does}${more ? `\n${more}` : ''}\nAll of them, and how a column is written: featherbase make --help`

function advancedHelp(group) {
  const selected = group ? { [group]: groups[group] } : groups
  if (group && !groups[group]) throw new DevError(`Unknown administration group ${group}. Run featherbase advanced --help`)
  return `Featherbase advanced administration\n\n${Object.entries(selected).map(([name, commands]) =>
    `  ${name}: ${commands.join(', ')}\n    featherbase advanced ${name} <command> [arguments]`).join('\n\n')}

Existing server command arguments are documented at apps/server/src/cli.ts.
Mutations target the selected DATABASE_URL. Commands requiring input use stdin;
console requires an interactive terminal. Apps are installed only by explicit name.`
}

async function main(argv) {
  const [action, ...args] = argv.filter((arg) => arg !== '--')
  if (!action || action === '--help' || action === 'help') return console.log(help.root)
  if (action === 'make') return console.log(help.make)
  if (!Object.hasOwn(makers, action) && !['doctor', 'setup', 'start', 'health', 'reset', 'validate', 'advanced'].includes(action)) throw new DevError(`Unknown command "${action}". Run featherbase --help`)
  if (action === 'advanced') {
    const [group, operation, ...rest] = args
    if (!group || group === '--help') return console.log(advancedHelp())
    if (!operation || operation === '--help') return console.log(advancedHelp(group))
    if (!groups[group]?.includes(operation)) throw new DevError(`Unknown command in ${group}. Run featherbase advanced --help`)
    if (rest.includes('--help')) return console.log(advancedHelp(group))
    if (operation === 'console' && !process.stdin.isTTY) throw new DevError('Console needs an interactive terminal. Run featherbase advanced --help')
    return delegate([operation, ...rest], true)
  }
  if (args.includes('--help')) return console.log(help[action])
  if (action === 'start') return start(args)
  if (action === 'validate') return fromFiles('src/validate-cli.ts', args)
  if (action === 'doctor' || Object.hasOwn(makers, action)) return fromFiles('src/authoring/cli.ts', [action, ...args])
  if (action === 'reset') {
    let name
    let clientFolder
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]
      if (arg === '--yes') continue
      if (arg === '--client-folder') {
        clientFolder = args[++i]
        if (!clientFolder) throw new DevError('--client-folder takes a folder. Run featherbase reset --help')
        continue
      }
      if (arg.startsWith('-')) throw new DevError(`Unknown option ${arg}. Run featherbase reset --help`)
      if (name) throw new DevError('Name only one site. Run featherbase reset --help')
      name = arg
    }
    const instance = resolveInstance(name, root, { clientFolder })
    return resetInstance(instance, instanceEnvironment(instance), args.includes('--yes'))
  }
  for (const arg of args) if (action !== 'health' || arg !== '--json') throw new DevError(`Unknown option ${arg}. Run featherbase ${action} --help`)
  if (action === 'health') return delegate(['health', ...args])
  await prepareInstance(resolveInstance(), { ...instanceEnvironment(), ALLOW_MOCK_OAUTH: '1' })
}

/** No instance and no database: only the caller's folder, for its paths. */
function fromFiles(entry, args) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', entry, `--cwd=${process.cwd()}`, ...args], {
    cwd: join(root, 'apps/server'), stdio: 'inherit',
  })
  if (result.error) throw new DevError('Could not start Featherbase. Run pnpm install, then try again.')
  process.exitCode = result.status ?? 1
}

function delegate(args, mutation = false) {
  const env = instanceEnvironment()
  if (mutation) {
    const target = new URL(env.DATABASE_URL)
    console.error(`Target: database ${decodeURIComponent(target.pathname.slice(1))} on ${target.hostname}:${target.port || 5432}`)
  }
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], {
    cwd: join(root, 'apps/server'), env, stdio: 'inherit',
  })
  if (result.error) throw new DevError('Could not start Featherbase. Run pnpm install, then try again.')
  process.exitCode = result.status ?? 1
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`Featherbase: ${error.message}`)
  process.exitCode = 1
})
