// #1990: where a screen draws a control by hand that the UI kit has, or takes one from a stock component library. Such
// a control misses every later fix to the kit's own. `featherbase validate` lists these for an app, and
// apps/web/test/hand-made-controls-guard.test.ts holds the platform's own screens to the ones already there.
import { withoutComments } from './browser-writes'

/** What is counted, and the kit's parts to use in its place. A kind is here only once the kit has a part for it: not
 *  yet ticks, radio buttons, file choosers, sliders (NOT_TYPED_IN). `use`: where which part to take depends on what is
 *  shown. A table is a Record List or a Data List (#1819, ADR 0039). */
export const KIT_PARTS = {
  button: { drawn: '<button>', parts: ['Button', 'ChipButton', 'Segmented'] },
  input: { drawn: '<input>', parts: ['TextInput', 'SearchInput', 'PasswordInput', 'ColumnField'] },
  select: { drawn: '<select>', parts: ['Select', 'Dropdown'] },
  textarea: { drawn: '<textarea>', parts: ['TextArea'] },
  window: { drawn: 'window', parts: ['ConfirmDialog', 'Dialog', 'DrillPane', 'PeekCard'] },
  menu: { drawn: 'menu or pick list', parts: ['Dropdown', 'RecordPicker', 'PersonPicker', 'ActionDisclosure'] },
  tabs: { drawn: 'row of tabs', parts: ['ContentTabs', 'TabBar'] },
  table: { drawn: 'table', parts: ['RecordList', 'DataList'], use: 'RecordList for records, or DataList for what is not a record,' },
} as const satisfies Record<string, { drawn: string; parts: readonly string[]; use?: string }>
export type ControlKind = keyof typeof KIT_PARTS

const NOT_TYPED_IN = /\stype=\{?\s*['"](?:checkbox|radio|file|range|color|hidden)['"]/
/** A role given in the markup, as it is or chosen in braces; not one in a selector, `[role="dialog"]`. */
const role = (names: string) => new RegExp(`(?<!\\[)\\brole=(?:\\{[^{}]*?)?['"](?:${names})['"]`, 'g')
const ROLES: Partial<Record<ControlKind, RegExp>> = { window: role('dialog|alertdialog'), menu: role('menu|listbox|combobox'), tabs: role('tablist'),
  // A <table> that says its role as well is one table.
  table: new RegExp(`(?<!<table\\b[^>]*)${role('table|grid').source}`, 'g') }

/** One opening tag's text, from its `<` to the `>` that ends it: not one inside braces or quotes. Empty when
 *  no end is found, so that the element is counted. */
function openingTag(code: string, start: number): string {
  let braces = 0
  let quote = ''
  for (let at = start; at < code.length; at++) {
    const char = code[at]!
    if (quote) { if (char === quote) quote = '' }
    else if (char === '"' || char === "'" || char === '`') quote = char
    else if (char === '{') braces++
    else if (char === '}') braces--
    else if (char === '>' && !braces) return code.slice(start, at + 1)
  }
  return ''
}

/** How many controls of each kind a screen's source draws by hand; a kind it has none of is left out. An element that is
 *  two kinds (an `<input role="combobox">`) counts as both. Comments don't count. */
export function handMadeControls(source: string): Partial<Record<ControlKind, number>> {
  const code = withoutComments(source)
  const found: Partial<Record<ControlKind, number>> = {}
  const add = (kind: ControlKind, count: number) => { if (count) found[kind] = (found[kind] ?? 0) + count }
  for (const match of code.matchAll(/<(button|input|select|textarea|dialog|table)(?=[\s/>])/g)) {
    if (match[1] === 'input' && NOT_TYPED_IN.test(openingTag(code, match.index))) continue
    add(match[1] === 'dialog' ? 'window' : match[1] as ControlKind, 1)
  }
  for (const [kind, pattern] of Object.entries(ROLES)) add(kind as ControlKind, [...code.matchAll(pattern)].length)
  return found
}

const IMPORT = /\b(?:from|import)\s*\(?\s*['"]([^'"\n]+)['"]/g
/** shadcn's own folder (components/ui, or the kit's private src/ui), and the libraries its parts and their like are made of. */
const STOCK = /(?:^|\/)components\/ui(?:\/|$)|(?:^|\/)ui-kit\/src\/ui(?:\/|$)|^(?:@base-ui(?:-components)?|@radix-ui|@headlessui|@ark-ui|@ariakit|@mui|@chakra-ui|@mantine)\/|^(?:radix-ui|react-aria-components|cmdk|vaul|sonner|antd)(?:\/|$)/

/** What a screen imports of a stock component library, in place of the kit. */
export function stockImports(source: string): string[] {
  return [...withoutComments(source).matchAll(IMPORT)].map((match) => match[1]!).filter((from) => STOCK.test(from))
}

/** What to use in place of a hand-made control of this kind. */
export function inPlaceOf(kind: ControlKind): string {
  const { parts, use }: { parts: readonly string[]; use?: string } = KIT_PARTS[kind]
  return `use ${use ?? `${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} or ` : ''}${parts.at(-1)}`} of @featherbase/ui-kit`
}

/** What `featherbase validate` says of an app's screens, by file: one line for each kind drawn by hand, and one for
 *  stock components. */
export function handMadeReport(screens: { file: string; source: string }[]): string[] {
  const counted = screens.map(({ file, source }) => ({ file, found: handMadeControls(source) }))
  const lines = (Object.keys(KIT_PARTS) as ControlKind[]).flatMap((kind) => {
    const files = counted.flatMap(({ file, found }) => (found[kind] ? [{ file, count: found[kind] }] : []))
    if (!files.length) return []
    const total = files.reduce((sum, { count }) => sum + count, 0)
    return [`draws its own ${KIT_PARTS[kind].drawn}: ${total} (${files.map(({ file, count }) => `${file}: ${count}`).join(', ')}): ${inPlaceOf(kind)}`]
  })
  const stock = screens.flatMap(({ file, source }) => stockImports(source).map((from) => `${file}: ${from}`))
  if (stock.length) lines.push(`imports a stock component (${stock.join(', ')}): a screen takes its controls from @featherbase/ui-kit`)
  return lines
}
