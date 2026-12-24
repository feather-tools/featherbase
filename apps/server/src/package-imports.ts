// ADR 0030 §4, "The surface is enforced": `featherbase validate` refuses an import of a name that
// @featherbase/ui-kit or @featherbase/sdk does not export, so no app comes to depend on the
// platform. The names are read from the two packages' entry files, following each `export * from
// './…'`, so the list and the check cannot drift apart.
//
// An app's page gets these packages at run time from the platform (platform-modules.ts), so a
// name they do not export would not even be there: this says so before the page is built. A rename
// is made outright (ADR 0030 §4), so a client that moves its pin learns here what to fix.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const platformRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/** The packages an app may import from the platform, and each one's entry file. */
export const PLATFORM_PACKAGES: Readonly<Record<string, string>> = {
  '@featherbase/ui-kit': 'packages/ui-kit/src/index.ts',
  '@featherbase/sdk': 'packages/sdk/src/index.ts',
}
/** An app's build configuration may use the preset as well (packages/sdk/vite.mjs). */
const BUILD_ONLY = { '@featherbase/sdk/vite': ['featherbasePackage', 'PLATFORM_MODULES'] }
const CONFIG_FILE = /(^|\/)vite\.config\.[cm]?[jt]s$/
/** The package that took the place of an entry an app once used, or null (ADR 0030). */
function replacement(specifier: string): string | null {
  if (/^@featherbase\/shop-floor\/app-(client|start)$/.test(specifier)) return '@featherbase/sdk'
  if (/^@featherbase\/(shop-floor(\/|$)|ui-kit\/internal$)/.test(specifier)) return '@featherbase/ui-kit'
  if (/^@featherbase\/app-sdk(\/|$)/.test(specifier)) return '@featherbase/sdk'
  return null
}
/** An app's tests may use the platform's test kit (ADR 0029), packed for them; its screens may not. */
const TEST_KIT = /^@featherbase\/app-test-kit(\/|$)/
export const TEST_FILE = /(^|\/)[^/]+-test\/|\.test\.[cm]?[jt]sx?$|(^|\/)vitest[^/]*\.config\.[cm]?[jt]s$/

/** The names an entry file exports: each `export { a, type B, c as d } from '…'`, `export type { … }` and
 *  `export function a` (or const, class, type…), and every name of a file it passes on whole with
 *  `export * from './…'`. */
export function exportedNames(file: string, names = new Set<string>()): Set<string> {
  const source = readFileSync(file, 'utf8')
  for (const [, list] of source.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g))
    for (const item of list!.split(','))
      if (item.trim()) names.add(item.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()!.trim())
  for (const [, name] of source.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|interface|type|enum)\s+([\w$]+)/gm)) names.add(name!)
  for (const [, from] of source.matchAll(/export\s+(?:type\s+)?\*\s+from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const base = join(dirname(file), from!)
    const target = ['.ts', '.tsx', '/index.ts', '/index.tsx', ''].map((end) => base + end).find((path) => existsSync(path) && !path.endsWith('/'))
    if (!target) throw new Error(`${file} passes on ${from}, which is not there`)
    exportedNames(target, names)
  }
  return names
}

let surface: Map<string, Set<string>> | null = null
/** What each platform package exports, read from the platform's own files. */
export function platformSurface(): Map<string, Set<string>> {
  surface ??= new Map([
    ...Object.entries(PLATFORM_PACKAGES).map(([name, file]) => [name, exportedNames(join(platformRoot, file))] as const),
  ])
  return surface
}

export interface PlatformImport { file: string; line: number; specifier: string; names: string[] }

const SOURCE_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
const SKIPPED = new Set(['node_modules', 'dist', 'build', 'coverage'])
// import { a, type b } from '…'; import type { … } from '…'; import X, { a } from '…'; export { a } from '…';
// import * as X from '…'; import '…'; import('…')
const STATIC = /\b(?:import|export)\s+(type\s+)?([\w$]+\s*,\s*)?(\{[^}]*\}|\*\s+as\s+[\w$]+|[\w$]+)?\s*(?:from\s+)?(['"])(@featherbase\/[^'"]+)\4/g
const DYNAMIC = /\bimport\(\s*(['"])(@featherbase\/[^'"]+)\1\s*\)/g
const DESTRUCTURED = /\{([^{}]*)\}\s*=\s*(?:await\s+)?$/
const MEMBER = /^\s*\.\s*([\w$]+)/

/** Every import of a @featherbase/* package in one file's source, with the names it takes. A namespace
 *  or default import takes '*' or 'default'. */
export function platformImports(file: string, source: string): PlatformImport[] {
  const lineOf = (index: number) => source.slice(0, index).split('\n').length
  const found: PlatformImport[] = []
  for (const match of source.matchAll(STATIC)) {
    const [, , leadingDefault, clause, , specifier] = match
    const names: string[] = []
    if (leadingDefault) names.push('default')
    if (clause?.startsWith('{')) {
      for (const item of clause.slice(1, -1).split(','))
        if (item.trim()) names.push(item.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!.trim())
    } else if (clause?.startsWith('*')) names.push('*')
    else if (clause) names.push('default')
    found.push({ file, line: lineOf(match.index!), specifier: specifier!, names })
  }
  for (const match of source.matchAll(DYNAMIC)) {
    // `const { a, b: c } = await import('…')` takes a and b; `import('…').A` (a type) takes A.
    const before = DESTRUCTURED.exec(source.slice(Math.max(0, match.index! - 400), match.index!))
    const after = MEMBER.exec(source.slice(match.index! + match[0].length))
    const names = before ? before[1]!.split(',').map((item) => item.split(/[:=]/)[0]!.trim()).filter(Boolean) : after ? [after[1]!] : ['*']
    found.push({ file, line: lineOf(match.index!), specifier: match[2]!, names })
  }
  return found
}

/** What is wrong with one import, or null. */
export function importProblem(use: PlatformImport, surface = platformSurface()): string | null {
  const where = `${use.file}:${use.line}`
  const gone = replacement(use.specifier)
  if (gone) return `${where} imports ${use.specifier}, which is gone: use ${gone}`
  if (TEST_KIT.test(use.specifier))
    return TEST_FILE.test(use.file) ? null : `${where} imports ${use.specifier}, which is for an app's tests: a test file, a folder ending in -test, or a vitest config`
  const buildOnly = BUILD_ONLY[use.specifier as keyof typeof BUILD_ONLY]
  if (buildOnly && CONFIG_FILE.test(use.file)) {
    const unknown = use.names.filter((name) => !buildOnly.includes(name))
    return unknown.length ? `${where} imports ${unknown.join(', ')} from ${use.specifier}, which exports only ${buildOnly.join(', ')}` : null
  }
  const exported = surface.get(use.specifier)
  if (!exported) {
    const known = [...surface.keys()].join(' and ')
    return `${where} imports ${use.specifier}: an app uses the platform only through ${known}, by their names`
  }
  if (use.names.includes('*')) return `${where} imports all of ${use.specifier}: import the names it uses, so each one is checked`
  const unknown = use.names.filter((name) => !exported.has(name))
  if (!unknown.length) return null
  return `${where} imports ${unknown.join(', ')} from ${use.specifier}, which does not export ${unknown.length === 1 ? 'it' : 'them'}: renamed or removed at this platform commit? ${PLATFORM_PACKAGES[use.specifier]} lists what it exports`
}

/** An app's source files, by their path in its folder; what it builds and installs left out. */
export function sourceFiles(folder: string, prefix = ''): string[] {
  return readdirSync(join(folder, prefix), { withFileTypes: true }).flatMap((entry) => {
    const file = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) return SKIPPED.has(entry.name) || entry.name.startsWith('.') ? [] : sourceFiles(folder, file)
    return SOURCE_FILE.test(entry.name) ? [file] : []
  })
}

/** Each import in an app's folder of a platform name it may not use, as one line each. */
export function packageImportProblems(folder: string): string[] {
  const problems: string[] = []
  for (const file of sourceFiles(folder).sort()) {
    const source = readFileSync(join(folder, file), 'utf8')
    if (!source.includes('@featherbase/')) continue
    for (const use of platformImports(relative(folder, join(folder, file)).split(sep).join('/'), source)) {
      const problem = importProblem(use)
      if (problem) problems.push(problem)
    }
  }
  return problems
}
