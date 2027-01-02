import type { TableController } from '../controllers'
import { sql } from '../db'
import { AppError } from '../errors'
import { RUNS_AT } from '../jobs'
import { nextLoad, type Loads } from '../datasets'

// #1977: a Dataset row is there because an installed app declares it. Only
// when it loads can be changed (every other column is read-only), by a System
// Manager, since no role is granted this Table; from then on that is the
// site's choice, not the app's suggestion.
const controller: TableController = {
  table: 'Dataset',
  hooks: {
    before_validate: async ({ row, old, isNew }) => {
      if (isNew || !old) throw new AppError('ValidationError', 'A dataset is added by the app that declares it')
      row.runs_at = String(row.runs_at).trim()
      if (!RUNS_AT.test(row.runs_at as string))
        throw new AppError('ValidationError', 'Give the time as HH:MM on the 24-hour clock, such as 06:00 or 21:30', { runs_at: 'HH:MM, such as 06:00' })
      if (row.loads === old.loads && row.runs_at === old.runs_at) return
      row.chosen = true
      row.next_load_at = await nextLoad(row.loads as Loads, row.runs_at as string)
    },
    // #2031: the datasets of a set are one load, so the choice is the set's.
    after_save: async ({ row, old }) => {
      if (!old?.switches_with || (row.loads === old.loads && row.runs_at === old.runs_at)) return
      await sql`update dataset set loads = ${row.loads as string}, runs_at = ${row.runs_at as string}, next_load_at = ${row.next_load_at as Date | null},
        chosen = true, updated_at = now() where app = ${old.app as string} and switches_with = ${old.switches_with as string} and row_id <> ${old.row_id as string}`
    },
    before_rename: async () => {
      throw new AppError('ValidationError', "A dataset's name is its app's")
    },
    on_trash: async () => {
      throw new AppError('ValidationError', 'A dataset goes when its app no longer declares it')
    },
  },
}

export default controller
