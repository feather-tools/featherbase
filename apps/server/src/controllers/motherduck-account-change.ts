import type { TableController } from '../controllers'
import { AppError } from '../errors'
import { recordBeside } from '../record-history'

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
    // #1922: what is said is told on the account itself, beside what happened to it.
    after_save: async ({ row, old, user }) => {
      const said = (each: Record<string, unknown> | undefined) => JSON.stringify(['reason', 'details', 'asked_by', 'ticket'].map((column) => each?.[column] ?? null))
      if (!row.reason || said(row) === said(old)) return
      await recordBeside(user, 'MotherDuck Account', String(row.account), { reason: { about: String(row.change_kind), why: [row.reason, row.details].filter(Boolean).join('. '),
        ...(row.asked_by ? { asked_by: String(row.asked_by) } : {}), ...(row.ticket ? { ticket: String(row.ticket) } : {}) } })
    },
  },
}

export default controller
