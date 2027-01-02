// #1961: anyone names who raised a ticket. Tickets needs two things for it that no app may do for an ordinary caller:
// give a private request to its new raiser, and find or add the person an email address names. Both open here, for two of
// Tickets' own actions and nowhere else, so no other app, action or read gains anything.
import { recordBeside } from './record-history'
import { actingAs, NOT_WHILE_ACTING } from './view-as-context'
import { sql } from './db'
import { saveDoc } from './document'
import { AppError } from './errors'
import { addressHolders, foldName, lockAddress, looksLikeEmail, normaliseEmail } from './identities'
import { isPrivileged } from './permissions'
import { personByEmail } from './people-directory'
import { isSignedInPerson } from './person-codes'
import { starterName } from './person-name'
import { readsRow } from './runtime-mail'
import { runAsSystemActor } from './system-actor'

const TICKET = 'tickets.ticket'
/** A private ticket's request, reached through a grant on the rows a person created. */
export const REQUEST = 'tickets.request'
/** Its history, whose readers follow the request. */
export const HISTORY = 'tickets.event'

/** Whether this action names a ticket's raiser. */
export const namesARaiser = (app: string, action: string) => app === 'tickets' && (action === 'create' || action === 'change_raiser')

const LONGEST = 140
const refusedField = (message: string) => new AppError('ValidationError', message, { raiser: message })
/** The one refusal for an address that is somebody's the search would not offer: it says neither who nor why. */
const notToBeNamed = () => refusedField('That address cannot be named. Pick the person by name, or ask an administrator')

/** The people part of one action that names a raiser. */
export function peopleByAddress(user: string) {
  const added = new Set<string>()
  return {
    /** The person whose address this is, as the people search would find them; added when nobody has it. */
    async findOrAdd(address: string, name?: string): Promise<{ person: string; added: boolean }> {
      if (actingAs()) throw new AppError('PermissionError', NOT_WHILE_ACTING)
      if (typeof address !== 'string' || (name !== undefined && typeof name !== 'string')) throw refusedField('An address and a name are text')
      const email = normaliseEmail(address)
      // Anyone may type one here, so what no address holds (an invisible character, "<meena@…>") is not taken for a new one.
      if (!email || !looksLikeEmail(email) || email.length > LONGEST || /[\p{C}<>(),;:"\\[\]]/u.test(email)) throw refusedField('That is not an email address')
      // Two tickets for one new address: the second waits here, and then finds the person the first one added.
      await lockAddress(sql, email)
      const known = await personByEmail(email, user)
      if (known) return { person: known, added: false }
      // Taken by somebody the search does not offer, or used by somebody to sign in: theirs (#1266). And an automation the
      // search answers about some people only is not told which addresses are free.
      const [taken] = await sql`select 1 from person where lower(trim(email)) = ${foldName(email)}
        union all select 1 from person_identifier where system = 'email' and value = ${foldName(email)} and upper_inf(valid) limit 1`
      if (taken || (await addressHolders([email], '', 'email')).size || !(await isSignedInPerson(user) || await isPrivileged(user))) throw notToBeNamed()
      const given = (name ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
      if (given.length > LONGEST) throw refusedField(`A name is at most ${LONGEST} characters`)
      // Made by whoever named them, with no role and no way to sign in: letting them in is an administrator's.
      const person = await runAsSystemActor(user, () => saveDoc('Person', { email, full_name: starterName(given, email), enabled: true, roles: [] }, user, 'insert'))
      added.add(String(person.row_id))
      return { person: String(person.row_id), added: true }
    },
    /** Says in the history of a person this action added which ticket they were added for. */
    async addedFor(person: string, ticket: string): Promise<void> {
      if (!added.has(person) || typeof ticket !== 'string' || !(await readsRow(user, TICKET, ticket)))
        throw new AppError('ValidationError', 'Only a person this action added is said to be added for a ticket')
      await recordBeside(user, 'Person', person, { reason: { about: 'adding this person', why: 'They raised a ticket', ticket } })
      added.delete(person)
    },
    /** Nobody is added without a ticket to show for it. */
    close() {
      if (added.size) throw new AppError('ValidationError', 'A person was added without saying for which ticket')
    },
  }
}
