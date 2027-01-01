// `featherbase doctor` (#1983; spec making-an-app): whether an app is ready, asked once. It runs the checks there are and
// holds none of its own: `featherbase validate` (the declaration, its steps, its imports, its sites), the comparison an
// upgrade makes of two declarations, and each app's own typecheck and tests. What it adds is what to do next.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { errorMessage } from '../errors'
import { canonical, migrationLedger, operationSchema } from '../runtime-migrations'
import { checkUpgradeDeclarations, parseManifest, readPackageDeclaration } from '../runtime-packages'
import { ownerLines, validate, type OwnerItem } from '../validate'
import { mainBranch } from './main-branch'

export interface Finding { where: string; message: string; next: string }
export interface Check {
  check: 'validate' | 'versions' | 'types' | 'tests'
  /** The app's folder, or null for a check of everything at once. */
  app: string | null
  status: 'passed' | 'failed' | 'skipped'
  /** In a few words: what passed, or why it was skipped. */
  note: string
  findings: Finding[]
}
export interface DoctorReport {
  /** Everything asked for passed. A skipped check says why, and does not count against it. */
  ok: boolean
  checks: Check[]
  /** What changed since the main branch that an owner agrees to: shown, never a failure. */
  needsOwner: OwnerItem[]
}

/** The last lines of a script's output: where a typecheck and a test run say what is wrong. */
const TAIL = 40

/** One of the app's own npm scripts, as a check. */
function script(check: 'types' | 'tests', name: 'typecheck' | 'test', app: string, folder: string): Check {
  const made = (status: Check['status'], note: string, findings: Finding[] = []): Check => ({ check, app, status, note, findings })
  const { scripts } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  if (!scripts?.[name]) return made('skipped', `no "${name}" script in package.json`)
  let installed = folder
  while (!existsSync(join(installed, 'node_modules'))) {
    if (installed === dirname(installed)) return made('failed', '', [{ where: app, message: 'Nothing is installed: there is no node_modules', next: 'Run npm install at the root of the repository' }])
    installed = dirname(installed)
  }
  const run = spawnSync('npm', ['run', '--silent', name], { cwd: folder, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 1 << 28 })
  if (run.status === 0) return made('passed', `npm run ${name}`)
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}${run.error ? errorMessage(run.error) : ''}`.trimEnd().split('\n')
  return made('failed', '', [{ where: app, message: output.slice(-TAIL).join('\n'), next: `Fix what it names, then run npm run ${name} in ${app}` }])
}

/** What a step can declare, from the grammar itself, so that it never falls behind. */
const KINDS = operationSchema.options.map((option) => option.shape.kind.value).join(', ')
const STEP_NEXT = `Make the last step say what changed: steps the main branch has stay as they are. Each change to a Table is one of its "operations", `
  + `and its "kind" is one of ${KINDS}. Write the kind, and featherbase validate names the fields it takes`

/** Whether a site holding the app as the main branch has it can take the app as it is here. */
async function versions(app: string, folder: string, since?: string): Promise<Check> {
  const made = (status: Check['status'], note: string, findings: Finding[] = []): Check => ({ check: 'versions', app, status, note, findings })
  const failed = (message: string, next: string) => made('failed', '', [{ where: app, message, next }])
  const main = mainBranch(folder, since)
  if (!main) return made('skipped', 'no history to compare with')
  const left = main.then('featherbase.json')
  const held = main.now('featherbase.json')
  const { manifest, pkg } = await readPackageDeclaration(folder)
  if (!held || !left) return made('passed', `${pkg.version}, new since ${main.ref}`)
  const { version: leftVersion, ...was } = left
  const same = (declared: unknown) => canonical(declared) === canonical(manifest)
  let unchanged: boolean
  try { unchanged = same(parseManifest(was)) } catch { unchanged = false }
  if (pkg.version === leftVersion)
    return unchanged ? made('passed', `${pkg.version}, declared as on ${main.ref}`)
      : failed(`featherbase.json changed and is still at version ${pkg.version}: a site that holds ${pkg.version} refuses it`,
        'Run featherbase make:step <what_changed>, which gives the next version and its step. A changed Table also needs the step\'s operations')
  const { version, ...declared } = held
  let prior: ReturnType<typeof parseManifest>
  // A declaration only an older platform reads cannot be compared; the upgrade itself still checks it.
  try { prior = parseManifest(declared) } catch (error) { return made('skipped', `${main.ref} holds a declaration this platform does not read: ${errorMessage(error)}`) }
  try {
    checkUpgradeDeclarations(manifest.name, { version, manifest: prior, packageName: main.now('package.json')?.name ?? pkg.name },
      { version: pkg.version, manifest, packageName: pkg.name }, migrationLedger(prior.migrations))
  } catch (error) {
    return failed(`From ${version} on ${main.ref} to ${pkg.version}: ${errorMessage(error)}`,
      version === leftVersion ? STEP_NEXT : `Take in ${main.ref} first, then give this change the version after ${version}`)
  }
  return made('passed', `${version} → ${pkg.version}`)
}

export interface DoctorOptions {
  paths: string[]
  cwd: string
  /** The commit to measure from, in place of the main branch. */
  since?: string
  /** Leave out the apps' tests, which need a database. */
  quick?: boolean
}

export async function doctor({ paths, cwd, since, quick }: DoctorOptions): Promise<DoctorReport> {
  const roots = paths.length ? paths : ['.']
  const main = mainBranch(resolve(cwd, roots[0]!), since)
  const report = await validate({ paths: roots, cwd, ...(since ? { since } : main ? { since: main.ref } : {}) })
  const found = report.apps.length || report.instances.length || report.errors.length
  const checks: Check[] = [{
    check: 'validate', app: null, status: report.ok && found ? 'passed' : 'failed',
    note: `${report.apps.length} app${report.apps.length === 1 ? '' : 's'}, ${report.instances.length} site${report.instances.length === 1 ? '' : 's'}`,
    findings: found ? report.errors.map((error) => ({ ...error, next: 'Fix it, then run featherbase validate' }))
      : [{ where: roots.join(', '), message: 'There is no app here', next: 'Name the folder of your app, or make one with featherbase make:app <name>' }],
  }]
  for (const { path } of report.apps) {
    const folder = resolve(cwd, path)
    checks.push(await versions(path, folder, since), script('types', 'typecheck', path, folder))
    checks.push(quick ? { check: 'tests', app: path, status: 'skipped', note: 'left out by --quick', findings: [] } : script('tests', 'test', path, folder))
  }
  return { ok: checks.every((check) => check.status !== 'failed'), checks, needsOwner: report.needsOwner ?? [] }
}

const MARK = { passed: '✓', failed: '✗', skipped: '-' }

export function formatDoctor(report: DoctorReport): string {
  const lines = report.checks.flatMap((check) => [
    `${MARK[check.status]} ${[check.check.padEnd(8), check.app, check.note].filter(Boolean).join('  ')}`,
    ...check.findings.flatMap((finding) => [
      ...(check.app ? [] : [`    ${finding.where}`]),
      ...finding.message.split('\n').map((line) => `    ${line}`), `    Next: ${finding.next}`]),
  ])
  if (report.needsOwner.length) lines.push('Needs an owner (changed since the main branch)', ...ownerLines(report))
  const skipped = report.checks.filter((check) => check.status === 'skipped').length
  const failed = report.checks.filter((check) => check.status === 'failed').length
  lines.push('', failed ? `Not ready: ${failed} check${failed === 1 ? '' : 's'} failed.` : `Ready${skipped ? `, with ${skipped} check${skipped === 1 ? '' : 's'} skipped` : ''}.`)
  return lines.join('\n')
}
