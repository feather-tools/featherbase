import type { TableController } from '../controllers'
import { answerLeft } from '../motherduck-accounts'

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
    // #1945: somebody who resigned is why the account went, wherever it is said.
    after_save: async ({ row, old, user }) => {
      if (row.outside_kind === 'Resigned' && old?.outside_kind !== 'Resigned') await answerLeft(user, String(row.row_id))
    },
  },
}

export default controller
