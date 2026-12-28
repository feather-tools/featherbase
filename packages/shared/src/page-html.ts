// #1410 (ADR 0032): a runtime page. A page is one HTML file, drawn in a frame inside Featherbase's shell.
// It places the platform's own list and form with a tag each, takes pieces off them (`without`), adds to them
// (<fb-action>, <fb-column>), and writes whatever else it wants as ordinary HTML, CSS and script.
//
// This file is the one place that says what those tags are. The save check reads it, so does the guide an agent
// reads, the frame that draws a page.
import type { ListFilter } from './filters'

export const PAGE_STATUSES = ['Draft', 'Published'] as const
export type PageStatus = (typeof PAGE_STATUSES)[number]
/** A page's name is its address: lower-case words joined by hyphens. */
export const PAGE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
export const pageHref = (name: string) => `/featherbase/admin/page/${encodeURIComponent(name)}`
/** The empty document every page is drawn in, with the platform's modules and look. */
export const PAGE_FRAME = '/featherbase/page-frame'
/** What the frame posts to the shell once it can take a page. The shell answers with a port. */
export const PAGE_READY = 'featherbase-page-ready'

/** The pieces of the platform's list, each of which a page (or a package) may take off. */
export const LIST_PIECES = ['bulk', 'views', 'search', 'filters', 'add-filter', 'quick-filter', 'tags', 'status', 'total', 'pager'] as const
export type ListPiece = (typeof LIST_PIECES)[number]

/** Each tag and its settings. `needs` must be given. */
export const PAGE_TAGS = {
  'fb-list': { needs: ['table'], settings: ['table', 'where', 'columns', 'sort', 'without', 'only', 'name'] },
  'fb-form': { needs: ['table'], settings: ['table', 'row', 'columns', 'without', 'set', 'label'] },
  'fb-action': { needs: ['label'], settings: ['label', 'name', 'set', 'when', 'primary'] },
  'fb-column': { needs: ['label', 'value'], settings: ['label', 'value'] },
  'fb-record': { needs: ['table', 'row'], settings: ['table', 'row'] },
} as const satisfies Record<string, { needs: readonly string[]; settings: readonly string[] }>
export type PageTagName = keyof typeof PAGE_TAGS
/** Attributes any HTML element carries. */
const ANY_ELEMENT = /^(?:id|class|style|title|hidden|slot|lang|dir|role|tabindex|on[a-z]+|data-.*|aria-.*)$/

/** Words in a list of names: "bulk, views" or "bulk views". */
export const words = (value: string | null | undefined): string[] => (value ?? '').split(/[\s,]+/).filter(Boolean)
const listed = (value: string | null | undefined): string[] => (value ?? '').split(',').map((part) => part.trim()).filter(Boolean)

/** The pieces a list is drawn without, from its `without` and `only`. */
export function piecesOff(without: string | null | undefined, only: string | null | undefined): ListPiece[] {
  const off = new Set(words(without)), on = only == null ? null : new Set(words(only))
  return LIST_PIECES.filter((piece) => off.has(piece) || (on !== null && !on.has(piece)))
}

/** What `me` and `today` stand for in a page's conditions and values. */
export interface PageFacts { me: string; today: string }
const valueOf = (raw: string, facts: PageFacts): unknown => {
  const text = raw.trim().replace(/^(["'])(.*)\1$/, '$2')
  if (text !== raw.trim()) return text
  if (text === 'me') return facts.me
  if (text === 'today') return facts.today
  if (text === 'blank') return null
  if (text === 'true' || text === 'false') return text === 'true'
  return text
}

const CONDITION = /^([A-Za-z_][\w]*)\s*(is not blank|is blank|not like|not in|like\b|in\b|!=|>=|<=|=|>|<)\s*([\s\S]*)$/
export interface PageCondition { column: string; op: string; value: string }
/** "status != Done and due_on < today": conditions joined by "and". Throws on one it cannot read. */
export function readConditions(where: string | null | undefined): PageCondition[] {
  if (!where?.trim()) return []
  return where.split(/\s+and\s+(?=(?:[^"']*["'][^"']*["'])*[^"']*$)/i).map((part) => {
    const found = CONDITION.exec(part.trim())
    if (!found || (!found[2]!.endsWith('blank') && !found[3]!.trim()))
      throw new Error(`"${part.trim()}" is not a condition. Write a column, one of = != > < >= <= like in, and a value: status != Done and due_on < today`)
    return { column: found[1]!, op: found[2]!, value: found[3]! }
  })
}
/** The conditions as the list API's filters. */
export function conditionFilters(where: string | null | undefined, facts: PageFacts): ListFilter[] {
  return readConditions(where).map(({ column, op, value }) => [
    column, op, op.endsWith('blank') ? '' : op.endsWith('in') ? listed(value.replace(/^\(|\)$/g, '')).map((each) => valueOf(each, facts)) : valueOf(value, facts),
  ])
}

const text = (value: unknown) => (value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value))
/** Whether a row meets the conditions: for a button shown on some rows only. The server decides everything else. */
export function meets(row: Record<string, unknown>, where: string | null | undefined, facts: PageFacts): boolean {
  return conditionFilters(where, facts).every(([column, op, wanted]) => {
    const has = row[column]
    const blank = has == null || has === ''
    if (op === 'is blank') return blank
    if (op === 'is not blank') return !blank
    if (op === 'in' || op === 'not in') return (wanted as unknown[]).map(text).includes(text(has)) === (op === 'in')
    if (op === 'like' || op === 'not like') return text(has).toLowerCase().includes(text(wanted).replaceAll('%', '').toLowerCase()) === (op === 'like')
    const both = !blank && Number.isFinite(Number(has)) && Number.isFinite(Number(wanted))
    // A date column may answer with a time; a page writes the day.
    const held = /^\d{4}-\d\d-\d\d$/.test(text(wanted)) ? text(has).slice(0, 10) : text(has)
    const order = both ? Number(has) - Number(wanted) : held === text(wanted) ? 0 : held < text(wanted) ? -1 : 1
    if (op === '=') return order === 0
    if (op === '!=') return order !== 0
    return !blank && (op === '>' ? order > 0 : op === '<' ? order < 0 : op === '>=' ? order >= 0 : order <= 0)
  })
}

/** "status = Done, done_on = today" as the values to save. Throws on one it cannot read. */
export function readValues(set: string | null | undefined, facts: PageFacts): Record<string, unknown> {
  return Object.fromEntries(listed(set).map((part) => {
    const found = /^([A-Za-z_]\w*)\s*=\s*([\s\S]+)$/.exec(part)
    if (!found) throw new Error(`"${part}" is not a value to save. Write a column, = and a value: status = Done, done_on = today`)
    return [found[1]!, valueOf(found[2]!, facts)]
  }))
}

export interface PageTag { tag: string; line: number; settings: Record<string, string>; within: string | null }
const unescaped = (value: string) => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const TOKEN = /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<(\/?)(fb-[\w-]+)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?|\s+|\/)*)>/gi
/** Every Featherbase tag a page writes in its HTML. One its script makes is not seen here. */
export function pageTags(html: string): PageTag[] {
  const found: PageTag[] = []
  const open: string[] = []
  for (const match of html.matchAll(TOKEN)) {
    const tag = match[3]?.toLowerCase()
    if (!tag) continue
    if (match[2]) { const at = open.lastIndexOf(tag); if (at >= 0) open.length = at; continue }
    const settings: Record<string, string> = {}
    for (const each of match[4]!.matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g))
      settings[each[1]!.toLowerCase()] = unescaped(each[2] ?? each[3] ?? each[4] ?? '')
    found.push({ tag, line: html.slice(0, match.index).split('\n').length, settings, within: open.at(-1) ?? null })
    open.push(tag)
  }
  return found
}

/** A column a page names, and where, for the server to check against the Table. */
export interface PageColumnUse { table: string; column: string; at: string }
export interface PageCheck { mistakes: Record<string, string>; tables: { table: string; at: string }[]; columns: PageColumnUse[] }

/** Checks what a page's tags say. It reports every mistake at once, each keyed by its line. What a page's own script
 *  does is not checked: it says so when it fails. */
export function checkPageHtml(html: string): PageCheck {
  const check: PageCheck = { mistakes: {}, tables: [], columns: [] }
  const tags = pageTags(html)
  let list: PageTag | null = null
  for (const { tag, line, settings, within } of tags) {
    const at = `line ${line}`
    const wrong = (what: string) => { check.mistakes[at] = check.mistakes[at] ? `${check.mistakes[at]}. ${what}` : what }
    const known = PAGE_TAGS[tag as PageTagName] as { needs: readonly string[]; settings: readonly string[] } | undefined
    if (!known) { wrong(`There is no <${tag}>. The tags are ${Object.keys(PAGE_TAGS).map((name) => `<${name}>`).join(', ')}`); continue }
    if (tag === 'fb-list') list = { tag, line, settings, within }
    if ((tag === 'fb-action' || tag === 'fb-column') && within !== 'fb-list') wrong(`<${tag}> goes inside an <fb-list>`)
    for (const need of known.needs) if (!settings[need]?.trim()) wrong(`<${tag}> needs ${need}`)
    for (const setting of Object.keys(settings))
      if (!known.settings.includes(setting) && !ANY_ELEMENT.test(setting)) wrong(`<${tag}> has no setting "${setting}". Its settings: ${known.settings.join(', ')}`)
    const table = (tag === 'fb-action' ? (within === 'fb-list' ? list?.settings.table : undefined) : settings.table)?.trim()
    if (table && tag !== 'fb-action') check.tables.push({ table, at })
    const uses = (columns: string[]) => { if (table) for (const column of columns) check.columns.push({ table, column, at }) }
    const read = (run: () => string[]) => { try { uses(run()) } catch (error) { wrong((error as Error).message) } }
    uses(words(settings.columns))
    if (tag === 'fb-form') uses(words(settings.without))
    if (tag === 'fb-list') {
      for (const setting of ['without', 'only'] as const)
        for (const piece of words(settings[setting]))
          if (!(LIST_PIECES as readonly string[]).includes(piece)) wrong(`A list has no piece "${piece}". Its pieces: ${LIST_PIECES.join(', ')}`)
      if (settings.sort?.trim()) {
        const sort = /^(\w+)(?:\s+(?:asc|desc))?$/.exec(settings.sort.trim())
        if (sort) uses([sort[1]!]); else wrong(`"${settings.sort}" is not a sort. Write a column, then asc or desc: due_on desc`)
      }
    }
    read(() => readConditions(settings.where).map((c) => c.column))
    read(() => readConditions(settings.when).map((c) => c.column))
    if (tag === 'fb-action' || tag === 'fb-form') read(() => Object.keys(readValues(settings.set, { me: '', today: '' })))
  }
  return check
}

/** Text replacements on a page, each found exactly once: how an agent changes a page without sending it all again. */
export interface PageEdit { old_text: string; new_text: string }
export function editPageHtml(html: string, edits: PageEdit[]): string {
  return edits.reduce((held, { old_text, new_text }, i) => {
    const times = old_text ? held.split(old_text).length - 1 : 0
    if (times !== 1) throw new Error(`Edit ${i + 1}: the text to replace is ${times ? `in the page ${times} times` : 'not in the page'}. Give enough of the text around it to find it once`)
    return held.replace(old_text, () => new_text)
  }, html)
}
