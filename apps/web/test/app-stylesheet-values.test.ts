// ADR 0030 §4: an app's stylesheet references Tailwind's theme and the kit's tokens and writes no values; the
// platform's ui-kit.css, served once at run time, holds the kit's. A standard class (max-w-3xl, bg-white) whose value
// the platform's file leaves out still works, because Tailwind writes its value in as a fallback; a read with no
// fallback and no value would not. This compiles the platform's stylesheet as its build does, then each app's with
// the classes its source uses, and checks that every value read without a fallback is defined.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { compile } from 'tailwindcss'
import { describe, expect, test } from 'vitest'

const web = join(__dirname, '..')
const repo = join(web, '../..')
const uiKit = join(repo, 'packages/ui-kit')
const require = createRequire(join(web, 'package.json'))

async function compileCss(file: string, candidates: string[]): Promise<string> {
  const compiler = await compile(readFileSync(file, 'utf8'), {
    base: dirname(file),
    loadStylesheet: async (id: string, base: string) => {
      const fromBase = createRequire(join(base, 'package.json'))
      const path = id === 'tailwindcss' ? require.resolve('tailwindcss/index.css') : id.startsWith('tailwindcss/') || id.startsWith('@featherbase/') ? require.resolve(id)
        : id.startsWith('@fontsource') ? fromBase.resolve(id) : join(base, id)
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
    },
  })
  return compiler.build(candidates)
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) return []
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

/** Every word in an app's source that could be a class; Tailwind keeps the ones it knows, as its scanner does. */
function candidatesIn(dir: string): string[] {
  const words = new Set<string>()
  for (const file of sourceFiles(dir)) for (const word of readFileSync(file, 'utf8').split(/[\s"'`{}()<>,;=]+/)) if (word) words.add(word)
  return [...words]
}

const defined = (css: string) => new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))
/** The values a stylesheet's rules read with no fallback, so they break when undefined. A read with a fallback
 * (`var(--featherbase-bar-height, 48px)`, set by the bar at run time) always has a value, and Tailwind's own
 * per-element variables (`--tw-*`) are set by the rules themselves. */
const read = (css: string) => new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]).filter((name) => !name.startsWith('--tw-')))

const platform = compileCss(join(uiKit, 'src/styles.css'), [])

const MADE_UP = join(repo, 'test-apps/fixtures/styled-page/src')
const APPS = { 'a made-up app (test-apps/fixtures/styled-page)': MADE_UP, Tickets: join(repo, 'example-apps/tickets/src') }

describe("every value an app's classes read is in the platform's stylesheet", () => {
  for (const [app, dir] of Object.entries(APPS)) {
    test(app, async () => {
      const css = await compileCss(join(dir, 'style.css'), candidatesIn(dir))
      const has = defined(await platform)
      const own = defined(css)
      expect([...read(css)].filter((name) => !has.has(name) && !own.has(name)).sort()).toEqual([])
    })
  }

  // The values the Jeyarama trial took for missing (JeyaramaGroup/featherbase-apps#35) are undefined in the
  // platform's file, but each class carries Tailwind's own value as a fallback, so it still works.
  test('the standard values the platform does not define come with their fallback', async () => {
    const css = await compileCss(join(MADE_UP, 'style.css'), candidatesIn(MADE_UP))
    for (const [name, value] of [['--container-3xl', '48rem'], ['--container-xl', '36rem'], ['--color-white', '#fff'], ['--font-weight-bold', '700'], ['--radius-sm', '0.25rem']]) {
      expect(css).toContain(`var(${name}, ${value})`)
    }
  })
})
