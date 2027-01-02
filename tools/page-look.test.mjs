// The page look (#1410) cannot drift from what its source builds without a test saying so.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { BUILT, CLASSES, ICONS, build, iconSvg, staleness } from './page-look.mjs'

const LOOK = dirname(BUILT)

test('an icon keeps every shape, whether lucide writes it on one line or several', () => {
  // The warning triangle's outline is written over several lines; its two marks on one each.
  assert.equal((iconSvg('triangle-alert').match(/<path /g) ?? []).length, 3)
  for (const name of ICONS) assert.match(iconSvg(name), /<(path|circle|rect|line|polyline|polygon|ellipse) /, name)
})

test('the committed stylesheet is what the generator builds today', () => {
  assert.deepEqual(staleness(), [])
  assert.equal(readFileSync(BUILT, 'utf8'), build())
})

/** The script is a plain browser script: loading it sets `fbLook` on the global object. */
async function lookScript() {
  await import(pathToFileURL(join(LOOK, 'page-look.js')).href)
  return globalThis.fbLook
}

const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\(/

test('the classes take every colour from a token', () => {
  const css = readFileSync(CLASSES, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const offending = css.split('\n').filter((line) => RAW_COLOUR.test(line.replace(/color-mix\(in oklab/g, '')))
  assert.deepEqual(offending, [], 'a colour written out in page-look/classes.css; use a token')
})

test('a donut’s ring gives each part its share, in the series colours', async () => {
  const fbLook = await lookScript()
  assert.equal(
    fbLook.donut([50, 25, 25]),
    'conic-gradient(var(--color-series-1) 0.00% 50.00%, var(--color-series-2) 50.00% 75.00%, var(--color-series-3) 75.00% 100.00%)',
  )
})
