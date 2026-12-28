import { tagKey } from 'shared'
import type { TableController } from '../controllers'
import { sql } from '../db'
import { AppError } from '../errors'
import { publishRowEvent } from '../realtime'

// #1656: what a tag may be, whichever way it is made or renamed: by tagging a row (/api/tags), or on the Tags page.
const controller: TableController = {
  table: 'Tag',
  hooks: {
    before_validate: async ({ row, old, tx }) => {
      const tag = String(row.tag ?? '').trim()
      const refused = (why: string) => new AppError('ValidationError', why, { tag: why })
      if (!tag) throw refused('A tag needs a word')
      // An address ending in /. or /.. is another one, so such a tag could never be taken off.
      if (/^\.{1,2}$/.test(tag)) throw refused('A tag cannot be "." or ".."')
      if (old && row.ref_table !== old.ref_table) {
        const why = 'A tag stays with its Table. Make another one for the other Table'
        throw new AppError('ValidationError', why, { ref_table: why })
      }
      row.tag = tag
      row.tag_key = tagKey(tag)
      const [taken] = await tx`
        select t.tag, coalesce(d.label, d.name) as used_on from tag t join table_def d on d.name = t.ref_table
        where t.ref_table = ${String(row.ref_table ?? '')} and t.tag_key = ${row.tag_key as string} and t.row_id <> ${String(row.row_id ?? '')}`
      if (taken) throw refused(`${taken.used_on} already has the tag "${taken.tag}"`)
    },
    // Pages open on its rows show the new word, so that no one goes on with the old one.
    after_commit: async ({ row, old }) => {
      if (!old || old.tag === row.tag) return
      const on = await sql`select ref_table, ref_name from tag_link where tag_id = ${String(row.row_id)}`
      for (const { ref_table, ref_name } of on) publishRowEvent(String(ref_table), String(ref_name), 'tagged')
    },
    // Taking it off every row at once could not be undone.
    on_trash: async ({ row, tx }) => {
      const [{ n }] = await tx`select count(*)::int as n from tag_link where tag_id = ${String(row.row_id)}`
      if (n) throw new AppError('ValidationError', `"${row.tag}" is on ${n} ${n === 1 ? 'record' : 'records'}. Take it off them first, or retire it: it stays on them, and is no longer offered`)
    },
  },
}

export default controller
