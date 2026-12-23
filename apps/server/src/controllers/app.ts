import { MADE_APP_NAME, MADE_APP_OPEN_TO, type MadeAppItem } from 'shared'
import type { TableController } from '../controllers'
import { AppError } from '../errors'

// #1757: an app made inside Featherbase. Its sidebar is checked on every save, whichever way it arrives: each item is
// a page or a Table that is there, named once.

/** Names an app may not take: the platform's own first path segments would hide it. */
const TAKEN = new Set(['featherbase', 'api', 'files', 'private', 'web', 'admin', 'app', 'apps', 'new'])

const controller: TableController = {
  table: 'App',
  hooks: {
    before_validate: async ({ row, isNew, tx }) => {
      const fields: Record<string, string> = {}
      const name = String(row.row_id ?? '')
      if (isNew && (!MADE_APP_NAME.test(name) || TAKEN.has(name)))
        fields.row_id = 'An app\'s name is its address: lower-case letters, digits and underscores, starting with a letter, such as "shop_planning"'
      if (row.open_to != null && !(MADE_APP_OPEN_TO as readonly unknown[]).includes(row.open_to)) fields.open_to = `An app is open to ${MADE_APP_OPEN_TO.join(' or ')}`
      const given = typeof row.sidebar === 'string' ? JSON.parse(row.sidebar || '[]') : row.sidebar ?? []
      const items: MadeAppItem[] = []
      const wrong: string[] = []
      if (!Array.isArray(given)) wrong.push('The sidebar is a list of items')
      else for (const [i, item] of given.entries()) {
        const { kind, name: of, label } = (item ?? {}) as Partial<MadeAppItem>
        const at = `Item ${i + 1}`
        if ((kind !== 'Page' && kind !== 'Table') || typeof of !== 'string' || !of) { wrong.push(`${at}: needs kind ("Page" or "Table") and name`); continue }
        if (items.some((had) => had.kind === kind && had.name === of)) { wrong.push(`${at}: the ${kind === 'Page' ? 'page' : 'Table'} "${of}" is in the sidebar already`); continue }
        const [there] = kind === 'Page'
          ? await tx`select 1 from page where row_id = ${of} and retired_at is null`
          : await tx`select 1 from table_def where name = ${of}`
        if (!there) { wrong.push(`${at}: there is no ${kind === 'Page' ? 'page' : 'Table'} "${of}"`); continue }
        items.push({ kind, name: of, ...(typeof label === 'string' && label.trim() ? { label: label.trim() } : {}) })
      }
      if (wrong.length) fields.sidebar = wrong.join('\n')
      const mistakes = Object.keys(fields).length
      if (mistakes) throw new AppError('ValidationError', `The app has ${mistakes === 1 ? 'a mistake' : `${mistakes} mistakes`}. Nothing was saved.`, fields)
      row.sidebar = items
    },
  },
}

export default controller
