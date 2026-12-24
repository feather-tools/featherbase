import { PAGE_NAME, checkPageHtml } from 'shared'
import type { TableController } from '../controllers'
import { orWhenAppUnavailable } from '../app-lifecycle'
import { AppError } from '../errors'
import { getMeta } from '../meta'
import { RESERVED_MODULE_MESSAGE, STANDARD_COLUMNS, isReservedModule } from '../table-engine'

// #1410 (ADR 0032): a page's tags are checked every time its HTML is saved, inside the save's transaction and whichever
// way it arrives (the form, the HTTP API, an agent). A wrong Table, column or setting on a tag is refused by its line:
// found later, it looks like an empty list. What the page's own script does is not checked.

type Tx = Parameters<NonNullable<TableController['hooks']['before_validate']>>[0]['tx']

async function mistakesIn(tx: Tx, html: string): Promise<Record<string, string>> {
  const { mistakes, tables, columns } = checkPageHtml(html)
  const add = (at: string, what: string) => { mistakes[at] = mistakes[at] ? `${mistakes[at]}. ${what}` : what }
  const known = new Map<string, Set<string> | null>()
  for (const { table, at } of tables) {
    if (known.has(table)) continue
    const [exists] = await tx`select 1 from table_def where name = ${table}`
    // #1764: the columns of an app that is off or can't run here can't be asked for, so they go unchecked: the page, and
    // the other apps' Tables on it, must still be saved.
    if (exists) known.set(table, await orWhenAppUnavailable(
      async () => new Set([...STANDARD_COLUMNS, ...(await getMeta(table)).columns.map((column) => column.column_name)]), () => null))
    else add(at, `There is no Table "${table}"`)
  }
  for (const { table, column, at } of columns) if (known.get(table)?.has(column) === false) add(at, `"${table}" has no column "${column}"`)
  return mistakes
}

const controller: TableController = {
  table: 'Page',
  hooks: {
    before_validate: async ({ row, isNew, tx }) => {
      const fields: Record<string, string> = {}
      if (isNew && !PAGE_NAME.test(String(row.row_id ?? '')))
        fields.row_id = 'A page\'s name is its address: lower-case words joined by hyphens, such as "reorder-plan"'
      if (typeof row.module === 'string' && isReservedModule(row.module)) fields.module = RESERVED_MODULE_MESSAGE.replace('this Table', 'this page')
      const held = (key: 'html' | 'draft_html') => (typeof row[key] === 'string' && row[key].trim() ? row[key] : null)
      const live = held('html'), draft = held('draft_html')
      if (!live && !draft) fields.draft_html = 'A page needs its HTML'
      // What is being worked on. A published page whose Table has changed since must not stop the draft that puts it right.
      const written = draft ?? live
      if (written) for (const [at, what] of Object.entries(await mistakesIn(tx, written))) fields[at] ??= what
      const mistakes = Object.keys(fields).length
      if (mistakes) throw new AppError('ValidationError', `The page has ${mistakes === 1 ? 'a mistake' : `${mistakes} mistakes`}. Nothing was saved.`, fields)
      row.html = live
      row.draft_html = draft
      row.status = live ? 'Published' : 'Draft'
      // What went wrong was said of the page as it was before this save.
      row.problem = null
    },
    // A page is never lost from navigation: its module's home page is made on
    // demand, as a new Table's is (#80). After the commit, like every other
    // write the save itself did not make.
    after_commit: async ({ row }) => {
      // A delete commits too, with no module to file anything under.
      if (typeof row.module === 'string') await (await import('../home-pages')).ensureModuleHomePage(row.module)
    },
  },
}

export default controller
