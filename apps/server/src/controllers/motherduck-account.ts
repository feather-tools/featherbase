import type { TableController } from '../controllers'

// #1922: an account has a person, or is nobody's. Giving it one takes the other away, on whichever page it is done.
const controller: TableController = {
  table: 'MotherDuck Account',
  hooks: {
    before_validate: async ({ row, old }) => {
      if (!row.person || !row.outside_kind) return
      if (row.person !== old?.person) row.outside_kind = null
      else row.person = null
    },
  },
}

export default controller
