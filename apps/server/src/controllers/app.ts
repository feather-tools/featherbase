import { MADE_APP_NAME, MADE_APP_OPEN_TO, RESERVED_APP_ROOTS, type MadeAppItem } from 'shared'
import type { TableController } from '../controllers'
import { AppError } from '../errors'
import { installedAppNames } from '../apps'

// #1757: an app made inside Featherbase. Its sidebar is checked on every save, whichever way it arrives: each item is
// a page or a Table that is there, named once.

/** Names no app takes: the platform's own addresses (an app saved as code is served at /<name>/). */
const TAKEN: ReadonlySet<string> = new Set(RESERVED_APP_ROOTS)

/** A sidebar that arrives as text: its list, or what is not one. */
function asList(text: string): unknown {
  try { return JSON.parse(text || '[]') } catch { return null }
}

const controller: TableController = {
  table: 'App',
  hooks: {
    before_validate: async ({ row, isNew, tx }) => {
      const fields: Record<string, string> = {}
      const name = String(row.row_id ?? '')
      if (isNew && (!MADE_APP_NAME.test(name) || TAKEN.has(name)))
        fields.row_id = 'An app\'s name is its address: lower-case letters, digits and underscores, starting with a letter, such as "shop_planning"'
      // An installed app of the same name would take this one's place at once (made-apps.ts).
      else if (isNew && (await installedAppNames()).includes(name)) fields.row_id = `There is an installed app named "${name}" already. Give this one another title.`
      if (row.open_to != null && !(MADE_APP_OPEN_TO as readonly unknown[]).includes(row.open_to)) fields.open_to = `An app is open to ${MADE_APP_OPEN_TO.join(' or ')}`
      const given = typeof row.sidebar === 'string' ? asList(row.sidebar) : row.sidebar ?? []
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
