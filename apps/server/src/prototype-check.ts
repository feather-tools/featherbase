// #2034: what a prototype of a platform screen may not do. A prototype is agreed as the screen that gets built, so it is
// held to what a built screen is held to (hand-made-controls.ts) and to a little more, because it is new: nothing but
// the kit, React and the shared names, and no look of its own. apps/web/test/prototypes-guard.test.ts runs this on every
// file of apps/web/src/prototypes, and `pnpm prototype` says the same when it starts. Reads source; runs nothing.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { KIT_PARTS, handMadeControls, inPlaceOf, stockImports, type ControlKind } from './hand-made-controls'

/** What a prototype may import besides its own neighbours in the prototypes folder. */
export const PROTOTYPE_IMPORTS = ['react', '@featherbase/ui-kit', 'shared']

const importsOf = (source: string) => [...source.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm), ...source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map((match) => match[1]!)
// A colour written out: a hex after a quote, a bracket, a colon or a space, or a colour function. `#2034` in a comment is an issue.
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
const COLOUR = /(?:[[('"`:,\s])#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9A-Za-z])|(?<![A-Za-z0-9-])(?:rgba?|hsla?|oklch|oklab|lch|lab|hwb)\(/g

/** What is wrong in one prototype's source, each said with what to do. Empty when it is made of the kit alone. */
export function prototypeFaults(source: string): string[] {
  const code = withoutComments(source)
  const faults: string[] = []
  const found = handMadeControls(source)
  for (const kind of Object.keys(KIT_PARTS) as ControlKind[])
    if (found[kind]) faults.push(`draws its own ${KIT_PARTS[kind].drawn} (${found[kind]}): ${inPlaceOf(kind)}`)
  for (const from of stockImports(source)) faults.push(`imports ${from}: use the part @featherbase/ui-kit exports`)
  for (const from of new Set(importsOf(code)))
    if (!PROTOTYPE_IMPORTS.includes(from) && !/^\.\/[\w-]+$/.test(from))
      faults.push(`imports ${from}: a prototype takes its parts from @featherbase/ui-kit, and its made-up rows live in the prototype itself`)
  const styled = (code.match(/\bstyle=\{/g) ?? []).length
  if (styled) faults.push(`sets a style of its own (${styled}): lay parts out with the kit's classes; a look the kit lacks goes inside NotInKit, made of the kit's parts`)
  const coloured = (code.match(COLOUR) ?? []).length
  if (coloured) faults.push(`writes a colour out (${coloured}): use a colour name of the kit, such as text-ink-muted`)
  return faults
}

/** The parts a source marks as not in the kit yet, in the order they appear. */
export function kitGaps(source: string): string[] {
  return [...withoutComments(source).matchAll(/<NotInKit\s+part=(?:"([^"]+)"|'([^']+)'|\{\s*['"`]([^'"`]+)['"`]\s*\})/g)].map((match) => match[1] ?? match[2] ?? match[3]!)
}

// `node --import tsx src/prototype-check.ts <file>…` (tools/prototype.mjs): one JSON line, what is wrong and what is missing.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2)
  console.log(JSON.stringify(files.map((file) => {
    const source = readFileSync(file, 'utf8')
    return { file, faults: prototypeFaults(source), gaps: kitGaps(source) }
  })))
}
