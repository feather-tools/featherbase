import type { TableController } from '../controllers'
import { AppError } from '../errors'
import { RUNS_AT } from '../jobs'
import { assertSystemManager } from '../permissions'
import { nextLoad, type Loads } from '../datasets'

// #1977: a Dataset row is there because an installed app declares it. A System
// Manager changes only when it loads (every other column is read-only), and
// that is from then on the site's choice, not the app's suggestion.
const controller: TableController = {
  table: 'Dataset',
  hooks: {
    before_validate: async ({ row, old, isNew, user }) => {
      await assertSystemManager(user)
      if (isNew || !old) throw new AppError('ValidationError', 'A dataset is added by the app that declares it')
      const at = row.loads === 'Daily' && row.runs_at != null ? String(row.runs_at).trim() : ''
      if (at && !RUNS_AT.test(at))
        throw new AppError('ValidationError', 'Give the time as HH:MM on the 24-hour clock, such as 06:00 or 21:30', { runs_at: 'HH:MM, such as 06:00' })
      row.runs_at = at || null
      if (row.loads === old.loads && row.runs_at === (old.runs_at ?? null)) return
      row.chosen = true
      row.next_load_at = await nextLoad(row.loads as Loads, row.runs_at as string | null)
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
