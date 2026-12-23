// ADR 0030 §1: an app may add rules to a Table that is not its own (another app's, or the
// instance's), visibly. It declares each in its featherbase.json `rules`; the Table's settings page lists
// them under "Rules from other apps", in the order they run, and a switched-off app's rules show
// as paused. Read from what each installation recorded, so an app whose files are not loaded here
// (switched off, or its artifact missing) is still listed, as paused.
import { sql } from './db'
import { activeApps } from './app-lifecycle'
import { installedPackageDeclarations } from './runtime-packages'

export interface PackageRule {
  /** The app's name and title, as its refusals name it ("Rule from <title>: …"). */
  app: string
  title: string
  /** What its validator checks on each save, and what its destructive guard refuses (delete, rename). */
  validate?: string
  guard?: string
  /** 1 for the first to run. All run after the Table's own rules. */
  order: number
  /** Its app is switched off or not running here, so the rule does not run. */
  paused: boolean
}

/** The rules other apps add to `table`, in the order they run: by app name. */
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
