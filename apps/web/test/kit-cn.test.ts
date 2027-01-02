// #1991: shadcn's files join classes with `cn`, which drops the earlier of two classes it takes for the same
// thing. It must know the kit's own sizes, or it takes `text-control` (a size) for a colour and drops it.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { cn } from '../../../packages/ui-kit/src/lib/utils'

test("the kit's own sizes are sizes, not colours: a colour beside one keeps both", () => {
  expect(cn('text-control text-ink')).toBe('text-control text-ink')
  expect(cn('text-control', 'text-ink-muted')).toBe('text-control text-ink-muted')
})

test("a later class replaces the kit's own size, radius, height, padding or shadow of the same kind", () => {
  expect(cn('text-sm', 'text-control')).toBe('text-control')
  expect(cn('text-control', 'text-base')).toBe('text-base')
  expect(cn('rounded-xl', 'rounded-card')).toBe('rounded-card')
  expect(cn('rounded-control', 'rounded-card')).toBe('rounded-card')
  expect(cn('min-h-9', 'min-h-control')).toBe('min-h-control')
  expect(cn('p-4', 'px-control-x')).toBe('p-4 px-control-x')
  expect(cn('px-4', 'px-control-x')).toBe('px-control-x')
  expect(cn('size-9', 'size-touch')).toBe('size-touch')
  expect(cn('shadow-lg', 'shadow-raised')).toBe('shadow-raised')
})

test('a later colour replaces an earlier one, in the kit\'s names and in shadcn\'s', () => {
  expect(cn('text-ink', 'text-ink-muted')).toBe('text-ink-muted')
  expect(cn('bg-popover', 'bg-raised')).toBe('bg-raised')
})

test('the rules worked out ahead are those of the sizes as they are now', () => {
  const kit = join(__dirname, '../../../packages/ui-kit')
  const { scripts } = JSON.parse(readFileSync(join(kit, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
  const into = mkdtempSync(join(tmpdir(), 'cn-rules-'))
  try {
    const [command, ...args] = scripts['class-rules']!.replace('src/lib/cn-rules.ts', join(into, 'cn-rules.ts')).split(' ')
    execFileSync(join(kit, 'node_modules/.bin', command!), args, { cwd: kit, stdio: 'pipe' })
    expect(readFileSync(join(into, 'cn-rules.ts'), 'utf8') === readFileSync(join(kit, 'src/lib/cn-rules.ts'), 'utf8'),
      'run: pnpm --filter @featherbase/ui-kit class-rules').toBe(true)
  } finally { rmSync(into, { recursive: true, force: true }) }
})
