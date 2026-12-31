import type { TableController } from '../controllers'
import { answerLeft } from '../motherduck-accounts'
import { recordBeside } from '../record-history'

// #1922: an account has a person, or a reason why not. Giving it one takes the other away, on whichever page it is done.
const controller: TableController = {
  table: 'MotherDuck Account',
  hooks: {
    before_validate: async ({ row, old }) => {
      // #1945: decided, so it no longer waits for somebody to.
      if (row.person || row.outside_kind) row.came_back_on = null
      if (!row.person || !row.outside_kind) return
      if (row.person !== old?.person) row.outside_kind = null
      else row.person = null
    },
    after_save: async ({ row, old, user }) => {
      const account = String(row.row_id)
      // #1945: somebody who resigned is why the account went, wherever it is said.
      if (row.outside_kind === 'Resigned' && old?.outside_kind !== 'Resigned') await answerLeft(user, account)
      // #1942: the people it concerns are told on their own records, whichever way the account was saved.
      const [from, to] = [old?.person ?? null, row.person ?? null]
      if (from === to) return
      if (from) await recordBeside(user, 'Person', String(from), { motherduck_account: { action: 'unlinked', account } })
      if (to) await recordBeside(user, 'Person', String(to), { motherduck_account: { action: 'linked', account } })
    },
  },
}

export default controller
