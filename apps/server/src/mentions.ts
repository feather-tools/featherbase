// Who an @ in a comment names.
//
// person-rename: a mention names a person, never a row id (ids are opaque):
// `@username`, or `@[Full Name]` for someone without a username. A name that
// matches no one, or more than one person, notifies nobody — never a guess.
// The address rule is about shape, not a list of domains: an `@` that follows
// a non-space character is inside an address (`name@gmail.com`) and mentions
// nobody; an `@` that starts a word is a mention (`@ravi.m`), which notifies
// only if someone holds that username.
import { sql } from './db'

const MENTION = /(?<![\w.@-])@\[([^\]\n]{1,140})\]|(?<![\w.@-])@([a-z0-9][a-z0-9._-]{2,63})/gi

/** Each mention in the text, as written and as it is looked up. */
function mentionsIn(content: string): { text: string; username?: string; name?: string }[] {
  return [...content.matchAll(MENTION)].map((m) => {
    if (m[1]) return { text: m[0], name: m[1].trim().replace(/\s+/g, ' ').toLowerCase() }
    // A full stop after a username is punctuation.
    const text = m[0].replace(/[._-]+$/, '')
    return { text, username: text.slice(1).toLowerCase() }
  })
}

export function mentionedNames(content: string): { usernames: string[]; names: string[] } {
  const found = mentionsIn(content)
  return { usernames: [...new Set(found.flatMap((m) => m.username ?? []))], names: [...new Set(found.flatMap((m) => m.name ?? []))] }
}

/** The person each mention in these texts names, by the mention as written: by username, or by a full name only one
 *  person has. A mention that names nobody is left out. */
export async function mentionedPeople(contents: string[], tx: typeof sql = sql): Promise<Map<string, string>> {
  const found = contents.flatMap(mentionsIn)
  const wanted = (key: 'username' | 'name') => [...new Set(found.flatMap((m) => m[key] ?? []))]
  const [usernames, names] = [wanted('username'), wanted('name')]
  const byUsername = usernames.length
    ? await tx`select row_id, lower(username) as key from person where not built_in and enabled and lower(username) in ${tx(usernames)}`
    : []
  const byName = names.length
    ? await tx`
        select min(row_id) as row_id, lower(regexp_replace(trim(full_name), '\\s+', ' ', 'g')) as key from person
        where not built_in and enabled and lower(regexp_replace(trim(full_name), '\\s+', ' ', 'g')) in ${tx(names)}
        group by key having count(*) = 1`
    : []
  const [usernameOf, nameOf] = [byUsername, byName].map((rows) => new Map(rows.map((row) => [String(row.key), String(row.row_id)])))
  return new Map(found.flatMap(({ text, username, name }) => {
    const person = username ? usernameOf!.get(username) : nameOf!.get(name!)
    return person ? [[text, person] as const] : []
  }))
}
