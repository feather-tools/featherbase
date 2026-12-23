// A page is a React component saved at run time (ADR 0034). This turns its source into code the page's frame runs:
// TypeScript and JSX taken off, and each import left as a request for one of the platform's modules by name, which
// the frame answers with the copy it already holds. So a page shares one React and one UI kit with the platform, and
// the same source builds unchanged inside an app's folder.
import { createHash } from 'node:crypto'
import { build, type Message } from 'esbuild'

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

async function compile(source: string): Promise<PageCode> {
  const tables = tablesNamed(source)
  try {
    const built = await build({
      stdin: { contents: source, loader: 'tsx', sourcefile: 'page.tsx' },
      bundle: true, write: false, format: 'cjs', jsx: 'automatic', target: 'es2022', logLevel: 'silent', outfile: 'page.js',
      plugins: [{
        name: 'page-imports',
        setup(the) {
          the.onResolve({ filter: /.*/ }, ({ path, kind }) => {
            if (kind === 'entry-point') return null
            if (PAGE_IMPORTS.has(path)) return { path, external: true }
            return { errors: [{ text: `A page may import only from react, @featherbase/ui-kit and @featherbase/sdk, not "${path}"` }] }
          })
        },
      }],
    })
    const code = built.outputFiles[0]!.text
    if (!/__export\(page_exports, \{[^}]*\bdefault: \(\) =>/.test(code)) return { code: null, mistakes: [NO_COMPONENT], tables }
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
  return made
}
