// A page is a React component saved at run time (ADR 0034). This turns its source into code the page's frame runs:
// TypeScript and JSX taken off, and each import left as a request for one of the platform's modules by name, which
// the frame answers with the copy it already holds. So a page shares one React and one UI kit with the platform, and
// the same source builds unchanged inside an app's folder.
import { createHash } from 'node:crypto'
import { transform, type Message } from 'esbuild'

/** What a page may import: what an app's page may (packages/sdk/vite.mjs, PLATFORM_MODULES). */
export const PAGE_IMPORTS: ReadonlySet<string> = new Set(['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@featherbase/ui-kit', '@featherbase/sdk'])

export interface PageCode {
  /** The code to run, or null when the source has mistakes. */
  code: string | null
  /** One line per mistake, as a person reads them. */
  mistakes: string[]
  /** The Tables the source names outright: `table="…"` on a component, and the first word given to useRows, useRow, createRow or saveRow. */
  tables: { table: string; line: number }[]
}

const said = ({ text, location }: Message) => `${location ? `Line ${location.line}: ` : ''}${text.charAt(0).toLowerCase()}${text.slice(1)}`
const NO_COMPONENT = 'A page needs the component to draw: export default function Page() { … }'
const TABLE_NAMED = /\btable=\{?\s*(["'])([^"'\n]+)\1|\b(?:useRows?|createRow|saveRow)\(\s*(["'])([^"'\n]+)\3/g

function tablesNamed(source: string): PageCode['tables'] {
  const found: PageCode['tables'] = []
  for (const match of source.matchAll(TABLE_NAMED)) found.push({ table: match[2] ?? match[4]!, line: source.slice(0, match.index).split('\n').length })
  return found
}

const ONLY = 'A page may import only from react, @featherbase/ui-kit and @featherbase/sdk'
const BY_NAME = 'A page imports by name only, from react, @featherbase/ui-kit and @featherbase/sdk'
/** The line of the source that first holds `text`, as the start of a mistake's line. */
const lineOf = (source: string, text: string | RegExp) => {
  const at = source.search(text)
  return at < 0 ? '' : `Line ${source.slice(0, at).split('\n').length}: `
}
const asMistake = (line: string, text: string) => `${line}${line ? text.charAt(0).toLowerCase() + text.slice(1) : text}`

/** What the compiled code asks for that a page may not: another module by name, or a module worked out as it runs. */
function importMistakes(source: string, code: string): string[] {
  const mistakes: string[] = []
  const named = new Set<string>()
  for (const [, , name] of code.matchAll(/\brequire\((["'])([^"'\n]+)\1\)/g)) named.add(name!)
  for (const name of named) {
    if (PAGE_IMPORTS.has(name)) continue
    mistakes.push(asMistake(lineOf(source, new RegExp(`(["'\`])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`)), `${ONLY}, not "${name}"`))
  }
  // Anything else that loads a module: `require(` or `import(` given something other than one plain name.
  if (/\bimport\s*\(/.test(code) || /\brequire\((?!(["'])[^"'\n]+\1\))/.test(code))
    mistakes.push(asMistake(lineOf(source, /\b(?:import|require)\s*\((?!\s*(["'])[^"'\n]+\1\s*\))/), BY_NAME))
  return mistakes
}

// The page is compiled alone, never bundled: esbuild reads no file for it, whatever the page asks to import. What it
// imports is checked in the code that comes out, where every import is one `require`.
async function compile(source: string): Promise<PageCode> {
  const tables = tablesNamed(source)
  try {
    const { code } = await transform(source, { loader: 'tsx', sourcefile: 'page.tsx', format: 'cjs', jsx: 'automatic', target: 'es2022', logLevel: 'silent' })
    const mistakes = importMistakes(source, code)
    if (mistakes.length) return { code: null, mistakes, tables }
    if (!/__export\(\w+, \{[^}]*\bdefault: \(\) =>/.test(code)) return { code: null, mistakes: [NO_COMPONENT], tables }
    return { code, mistakes: [], tables }
  } catch (error) {
    const errors = (error as { errors?: Message[] }).errors
    if (!errors?.length) throw error
    return { code: null, mistakes: errors.map(said), tables }
  }
}

const compiled = new Map<string, Promise<PageCode>>()
const KEPT = 200

/** The code of a page's source, and what is wrong with it. The same source is compiled once. */
export function compilePage(source: string): Promise<PageCode> {
  const key = createHash('sha256').update(source).digest('hex')
  const had = compiled.get(key)
  if (had) return had
  if (compiled.size >= KEPT) compiled.delete(compiled.keys().next().value!)
  const made = compile(source)
  compiled.set(key, made)
  // A compile that could not run at all is tried again the next time, never kept.
  made.catch(() => compiled.delete(key))
  return made
}
