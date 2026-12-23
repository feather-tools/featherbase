import { PAGE_NAME } from 'shared'
import type { TableController } from '../controllers'
import { AppError } from '../errors'
import { compilePage } from '../page-code'
import { RESERVED_MODULE_MESSAGE, isReservedModule } from '../table-engine'

// A page's source is checked every time it is saved, inside the save's transaction and whichever way it arrives (the
// form, the HTTP API, an agent): it must compile, import only what a page may, and name Tables that are there. Each
// mistake is refused by its line. What only shows when the page runs is kept as its problem (src/pages.ts).

type Tx = Parameters<NonNullable<TableController['hooks']['before_validate']>>[0]['tx']

/** A page from before pages were React components. */
const WAS_HTML = /^\s*<(?!>)/

async function mistakesIn(tx: Tx, source: string): Promise<string[]> {
  if (WAS_HTML.test(source) && !/export\s+default/.test(source))
    return ['A page is a React component now, not HTML. Write it again as page_guide describes: export default function Page() { … }']
  const { mistakes, tables } = await compilePage(source)
  const said = [...mistakes], asked = new Set<string>()
  for (const { table, line } of tables) {
    if (asked.has(table)) continue
    asked.add(table)
    const [exists] = await tx`select 1 from table_def where name = ${table}`
    if (!exists) said.push(`Line ${line}: there is no Table "${table}"`)
  }
  return said
}

const controller: TableController = {
  table: 'Page',
  hooks: {
    before_validate: async ({ row, isNew, tx }) => {
      const fields: Record<string, string> = {}
      if (isNew && !PAGE_NAME.test(String(row.row_id ?? '')))
        fields.row_id = 'A page\'s name is its address: lower-case words joined by hyphens, such as "reorder-plan"'
      if (typeof row.module === 'string' && isReservedModule(row.module)) fields.module = RESERVED_MODULE_MESSAGE.replace('this Table', 'this page')
      const held = (key: 'source' | 'draft_source') => (typeof row[key] === 'string' && row[key].trim() ? row[key] : null)
      const live = held('source'), draft = held('draft_source')
      if (!live && !draft) fields.draft_source = 'A page needs its source'
      // What is being worked on. A published page whose Table has changed since must not stop the draft that puts it right.
      const written = draft ?? live
      const wrong = written ? await mistakesIn(tx, written) : []
      if (wrong.length) fields[draft ? 'draft_source' : 'source'] = wrong.join('\n')
      const mistakes = wrong.length + Object.keys(fields).length - (wrong.length ? 1 : 0)
      if (mistakes) throw new AppError('ValidationError', `The page has ${mistakes === 1 ? 'a mistake' : `${mistakes} mistakes`}. Nothing was saved.${wrong.length ? `\n${wrong.join('\n')}` : ''}`, fields)
      row.source = live
      row.draft_source = draft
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
