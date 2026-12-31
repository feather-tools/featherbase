import type { TableController } from '../controllers'
import { recordBeside } from '../record-history'

// #1922: an account has a person, or is nobody's. Giving it one takes the other away, on whichever page it is done.
const controller: TableController = {
  table: 'MotherDuck Account',
  hooks: {
    before_validate: async ({ row, old }) => {
      if (!row.person || !row.outside_kind) return
      if (row.person !== old?.person) row.outside_kind = null
      else row.person = null
    },
    // #1942: the people it concerns are told on their own records, whichever way the account was saved.
    after_save: async ({ row, old, user }) => {
      const [from, to] = [old?.person ?? null, row.person ?? null]
      if (from === to) return
      const account = String(row.row_id)
      if (from) await recordBeside(user, 'Person', String(from), { motherduck_account: { action: 'unlinked', account } })
      if (to) await recordBeside(user, 'Person', String(to), { motherduck_account: { action: 'linked', account } })
    },
  },
}

export default controller
