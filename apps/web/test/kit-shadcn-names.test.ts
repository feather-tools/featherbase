// #1991: shadcn's files name colours in shadcn's words (background, popover, primary). In the kit those words are
// pointers to the kit's own colours, so a shadcn file is drawn in the one palette, in light, in dark and with an
// app's accent, and the set-up alone adds nothing to the stylesheet.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { compile } from 'tailwindcss'
import { expect, test } from 'vitest'

const web = join(__dirname, '..')
const kit = join(web, '../../packages/ui-kit/src')
const require = createRequire(join(web, 'package.json'))

/** The kit's stylesheet, compiled for just these class names. */
async function cssFor(classes: string[], stylesheet = readFileSync(join(kit, 'styles.css'), 'utf8')): Promise<string> {
  const compiler = await compile(stylesheet, {
    base: kit,
    loadStylesheet: async (id: string, base: string) => {
      const fromBase = createRequire(join(base, 'package.json'))
      const path = id === 'tailwindcss' ? require.resolve('tailwindcss/index.css') : id.startsWith('@fontsource') ? fromBase.resolve(id) : join(base, id)
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
    },
  })
  return compiler.build(classes)
}
const rule = (css: string, name: string) => css.match(new RegExp(`\\.${name.replace(/[:/]/g, '\\\\$&')}\\s*\\{[^}]*\\}`))?.[0] ?? ''

const POINTERS: [string, string][] = [
  ['background', 'surface'], ['foreground', 'ink'], ['card', 'surface'], ['card-foreground', 'ink'],
  ['popover', 'raised'], ['popover-foreground', 'ink'], ['primary', 'action'], ['primary-foreground', 'action-ink'],
  ['secondary', 'fill'], ['secondary-foreground', 'ink'], ['muted', 'subtle'], ['muted-foreground', 'ink-muted'],
  ['accent', 'hover'], ['accent-foreground', 'ink'], ['destructive', 'negative'], ['input', 'border-control'], ['ring', 'focus'],
  ['chart-1', 'series-1'], ['chart-2', 'series-2'], ['chart-3', 'series-3'], ['chart-4', 'series-4'], ['chart-5', 'series-5'],
  ['sidebar', 'canvas'], ['sidebar-foreground', 'ink'], ['sidebar-primary', 'action'], ['sidebar-primary-foreground', 'action-ink'],
  ['sidebar-accent', 'hover'], ['sidebar-accent-foreground', 'ink'], ['sidebar-border', 'border'], ['sidebar-ring', 'focus'],
]

test("each of shadcn's colour names is drawn with the kit's own colour, by its variable, so dark and an accent re-value it", async () => {
  const css = await cssFor(POINTERS.map(([name]) => `bg-${name}`))
  for (const [name, ours] of POINTERS) expect(rule(css, `bg-${name}`), name).toContain(`background-color: var(--color-${ours})`)
})

test("shadcn's `border` is the kit's own hairline already", async () => {
  expect(rule(await cssFor(['border-border']), 'border-border')).toContain('border-color: var(--color-border)')
})

test("shadcn's `dark:` follows the painted theme (data-theme), not the device", async () => {
  const css = await cssFor(['dark:bg-popover'])
  expect(css).toMatch(/\.dark\\:bg-popover:where\(\[data-theme=['"]?dark['"]?\], \[data-theme=['"]?dark['"]?\] \*\)/)
  expect(css).not.toMatch(/prefers-color-scheme: dark\)[^}]*\{[^}]*\.dark\\:bg-popover/)
})

test('the set-up alone adds nothing: with no shadcn class used, the stylesheet is the same as without the pointers', async () => {
  const without = readFileSync(join(kit, 'styles.css'), 'utf8').replace(/^@import '\.\/shadcn\.css';\n/m, '')
  expect(readFileSync(join(kit, 'styles.css'), 'utf8')).toContain("@import './shadcn.css';")
  expect(await cssFor(['bg-surface', 'text-ink'])).toBe(await cssFor(['bg-surface', 'text-ink'], without))
})

test('the pointers hold no colour value of their own', () => {
  const file = readFileSync(join(kit, 'shadcn.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  expect(file).not.toMatch(/#[0-9a-fA-F]{3,8}\b|oklch\(|rgb\(|hsl\(/)
})
