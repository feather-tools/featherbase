// ADR 0030 §1: a package may add rules to a Table that is not its own (another package's, or the
// instance's), visibly. It declares each in its featherbase.json `rules`; the Table's settings page lists
// them under "Rules from other packages", in the order they run, and a switched-off package's rules show
// as paused. Read from what each installation recorded, so a package whose files are not loaded here
// (switched off, or its artifact missing) is still listed, as paused.
import { sql } from './db'
import { activeApps } from './app-lifecycle'
import { installedPackageDeclarations } from './runtime-packages'

export interface PackageRule {
  /** The package's name and title, as its refusals name it ("Rule from <title>: …"). */
  app: string
  title: string
  /** What its validator checks on each save, and what its destructive guard refuses (delete, rename). */
  validate?: string
  guard?: string
  /** 1 for the first to run. All run after the Table's own rules. */
  order: number
  /** Its package is switched off or not running here, so the rule does not run. */
  paused: boolean
}

/** The rules other packages add to `table`, in the order they run: by package name. */
export async function packageRulesOn(table: string): Promise<PackageRule[]> {
  const enabled = new Set((await sql`select name from installed_app where runtime_package and enabled and not activation_pending`).map((r) => String(r.name)))
  return (await installedPackageDeclarations())
    .flatMap(({ manifest }) => {
      const rule = manifest.rules?.[table]
      return rule ? [{ app: manifest.name, title: manifest.title, ...rule }] : []
    })
    .sort((a, b) => a.app.localeCompare(b.app))
    .map((rule, i) => ({ ...rule, order: i + 1, paused: !enabled.has(rule.app) || !activeApps.has(rule.app) }))
}
