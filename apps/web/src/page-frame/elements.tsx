import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { conditionFilters, meets, piecesOff, readValues, words, type PageFacts } from 'shared'
import { Button, RecordLink, TableForm, TableList, pageCalls, usePlatformChange, type TableListShape } from '@featherbase/ui-kit'

// #1410 (ADR 0032): the platform's own screens as tags of a page. Each tag draws the shared component the Admin and
// every app uses; its settings say what to take off (`without`), and the tags inside it say what to add.

type Row = Record<string, unknown>
/** What the tags of a page share with the frame around them. */
export interface PageParts {
  facts: PageFacts
  toast: (message: string, tone?: 'positive' | 'negative') => void
  /** Something the page's author has to put right. */
  problem: (message: string) => void
  unsaved: (from: Element, unsaved: boolean) => void
  /** The page's own scripts have all run, so a function a tag names is there or never will be. */
  scriptsRun: () => boolean
}
let parts: PageParts | null = null
const placed = new Set<PageElement>()
/** The page's parts, before any of its tags is on the page. */
export const givePageParts = (given: PageParts) => { parts = given }
/** Draws every tag again: once the page's scripts have run. */
export const drawAgain = () => placed.forEach((element) => element.draw())

const attr = (element: Element, name: string) => element.getAttribute(name)?.trim() || undefined

abstract class PageElement extends HTMLElement {
  #root: Root | null = null
  #seen: MutationObserver | null = null
  abstract content(parts: PageParts): ReactNode

  connectedCallback() {
    if (this.#root || !parts) return
    const into = document.createElement('div')
    into.dataset.fbDrawn = ''
    this.append(into)
    this.#root = createRoot(into)
    // A script may change a setting, or add a button, at any time.
    this.#seen = new MutationObserver((changes) => {
      if (changes.some((change) => !into.contains(change.target))) this.draw()
    })
    this.#seen.observe(this, { attributes: true, childList: true, subtree: true })
    placed.add(this)
    this.draw()
  }
  disconnectedCallback() {
    // Moving a tag takes it off the page and puts it back at once.
    queueMicrotask(() => {
      if (this.isConnected) return
      placed.delete(this)
      this.#seen?.disconnect()
      const root = this.#root
      this.#root = null
      this.querySelector(':scope > [data-fb-drawn]')?.remove()
      root?.unmount()
    })
  }
  /** Only a tag that is on the page is drawn: it is placed, and watched, for just that long. */
  draw() {
    let content: ReactNode
    try { content = this.content(parts!) } catch (error) {
      const said = `<${this.localName}>: ${(error as Error).message}`
      parts!.problem(said)
      content = <p role="alert" className="rounded-control bg-negative-tint px-3 py-2 text-sm text-ink">{said}</p>
    }
    this.#root!.render(content)
  }
}

/** What a page's own function answered: words, or an element it made. */
function Made({ value }: { value: unknown }) {
  const place = useRef<HTMLSpanElement>(null)
  const node = value instanceof (document.defaultView as unknown as { Node: typeof Node }).Node ? value : null
  useEffect(() => { if (node) place.current?.replaceChildren(node) }, [node])
  return node ? <span ref={place} /> : <>{value == null ? '—' : String(value)}</>
}

interface RowAction { element: Element; label: string; name: string; set?: string; when?: string; primary: boolean }

function RowButton({ table, row, action, parts }: { table: string; row: Row; action: RowAction; parts: PageParts }) {
  const changed = usePlatformChange()
  const [busy, setBusy] = useState(false)
  const press = async () => {
    if (action.set === undefined) {
      // The page's own script does the rest.
      action.element.dispatchEvent(new CustomEvent('fb-action', { bubbles: true, detail: { name: action.name, row } }))
      return
    }
    setBusy(true)
    try {
      await pageCalls.patch(`/api/table/${encodeURIComponent(table)}/${encodeURIComponent(String(row.row_id))}`, { ...readValues(action.set, parts.facts), updated_at: row.updated_at })
      parts.toast('Saved')
    } catch (error) {
      const { message, fields } = error as { message: string; fields?: Record<string, string> }
      parts.toast(fields && Object.keys(fields).length ? Object.values(fields).join('. ') : message, 'negative')
    } finally {
      // Refused or not, the rows are read again: a refusal often means someone else changed the row.
      await changed(`list:${table}`)
      setBusy(false)
    }
  }
  return <Button variant={action.primary ? 'primary' : 'secondary'} disabled={busy} onClick={() => void press()}>{action.label}</Button>
}

class FbList extends PageElement {
  content(parts: PageParts) {
    const table = attr(this, 'table')
    if (!table) throw new Error('needs table')
    const lists = [...document.querySelectorAll('fb-list')]
    const [sort, dir] = words(attr(this, 'sort'))
    const kids = (tag: string) => [...this.querySelectorAll(tag)]
    const actions: RowAction[] = kids('fb-action').map((element) => ({
      element, label: attr(element, 'label') ?? '', name: attr(element, 'name') ?? attr(element, 'label') ?? '', set: attr(element, 'set'), when: attr(element, 'when'), primary: element.hasAttribute('primary'),
    }))
    // Read once here, so a condition or a value that cannot be read is said on the page, not on a click.
    for (const { when, set } of actions) { meets({}, when, parts.facts); readValues(set, parts.facts) }
    const extra = kids('fb-column').map((element) => {
      const label = attr(element, 'label') ?? '', name = attr(element, 'value') ?? ''
      const from = (this.ownerDocument.defaultView as unknown as Record<string, unknown>)[name]
      if (typeof from !== 'function' && parts.scriptsRun()) throw new Error(`the column "${label}" names the function ${name}, which the page does not have. Write window.${name} = (row) => …`)
      return { label, value: (row: Row) => (typeof from === 'function' ? <Made value={from(row)} /> : '…') }
    })
    const shape: TableListShape = {
      plain: true,
      without: piecesOff(attr(this, 'without'), this.getAttribute('only')),
      where: conditionFilters(attr(this, 'where'), parts.facts),
      columns: words(attr(this, 'columns')),
      sort: sort ? { field: sort, dir: dir === 'desc' ? 'desc' : 'asc' } : undefined,
      extraColumns: extra,
      rowActions: actions.length
        ? (row) => actions.filter((action) => meets(row, action.when, parts.facts)).map((action, i) => <RowButton key={`${action.label}${i}`} table={table} row={row} action={action} parts={parts} />)
        : undefined,
    }
    const at = lists.indexOf(this)
    return <TableList table={table} name={attr(this, 'name') ?? (at > 0 ? `list${at + 1}` : 'list')} {...shape} />
  }
}

class FbForm extends PageElement {
  content(parts: PageParts) {
    const table = attr(this, 'table')
    if (!table) throw new Error('needs table')
    const row = attr(this, 'row')
    return (
      <TableForm key={table} table={table} row={row} columns={words(attr(this, 'columns'))} without={words(attr(this, 'without'))}
        set={readValues(attr(this, 'set'), parts.facts)} label={attr(this, 'label')}
        onDirty={(dirty) => parts.unsaved(this, dirty)}
        onSaved={(saved) => {
          if (!row) parts.toast('Added')
          this.dispatchEvent(new CustomEvent('fb-saved', { bubbles: true, detail: { row: saved } }))
        }} />
    )
  }
  disconnectedCallback() { super.disconnectedCallback(); parts?.unsaved(this, false) }
}

class FbRecord extends PageElement {
  #name = ''
  connectedCallback() {
    // The words the page wrote are the link's; they are not drawn twice.
    if (!this.querySelector(':scope > [data-fb-drawn]')) { this.#name = this.textContent?.trim() ?? ''; this.textContent = '' }
    super.connectedCallback()
  }
  content() {
    const table = attr(this, 'table'), row = attr(this, 'row')
    if (!table || !row) throw new Error('needs table and row')
    return <RecordLink table={table} rowId={row} name={this.#name} canOpen="ask" />
  }
}

/** Tells the browser what the tags are. Once per document. */
export function definePageTags(): void {
  const tags = { 'fb-list': FbList, 'fb-form': FbForm, 'fb-record': FbRecord }
  for (const [name, element] of Object.entries(tags)) if (!customElements.get(name)) customElements.define(name, element)
}
