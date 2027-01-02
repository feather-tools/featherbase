import type { TableController } from '../controllers'
import { AppError } from '../errors'

const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

// #1922: kept in the one form an address is compared in, whatever was typed or pasted: "@Example.com" is example.com.
const controller: TableController = {
  table: 'Group Email Domain',
  hooks: {
    before_validate: async ({ row }) => {
      const domain = String(row.domain ?? '').trim().toLowerCase().replace(/^.*@/, '')
      if (!DOMAIN.test(domain)) throw new AppError('ValidationError', 'Give the part after the @, such as example.com', { domain: 'Give the part after the @, such as example.com' })
      row.domain = domain
    },
  },
}

export default controller
