import type { TableController } from '../controllers'
import { AppError } from '../errors'

// #1919: "Other" says nothing by itself, so it comes with a line of its own. A missing ticket is never refused: the change
// has already happened in MotherDuck.
const controller: TableController = {
  table: 'MotherDuck Account Change',
  hooks: {
    before_validate: async ({ row }) => {
      for (const column of ['details', 'ticket']) if (typeof row[column] === 'string') row[column] = String(row[column]).trim() || null
      if (row.reason === 'Other' && !row.details)
        throw new AppError('ValidationError', 'Say in a line what the other reason is', { details: 'Say what the reason is' })
    },
  },
}

export default controller
