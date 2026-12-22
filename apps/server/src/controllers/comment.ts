import type { sql } from '../db'
import type { TableController } from '../controllers'
import { checkDeletedComment, checkEditedComment, checkNewComment, settleNewComment } from '../conversation'
import { getDoc } from '../document'

// UI-018: a comment's @mentions. Who is told, and how, is the conversation's (conversation.ts).
//
// person-rename: a mention names a person, never a row id (ids are opaque):
// `@username`, or `@[Full Name]` for someone without a username. A name that
// matches no one, or more than one person, notifies nobody — never a guess.
// The address rule is about shape, not a list of domains: an `@` that follows
// a non-space character is inside an address (`name@gmail.com`) and mentions
// nobody; an `@` that starts a word is a mention (`@ravi.m`), which notifies
// only if someone holds that username.
const MENTION = /(?<![\w.@-])@\[([^\]\n]{1,140})\]|(?<![\w.@-])@([a-z0-9][a-z0-9._-]{2,63})/gi

export function mentionedNames(content: string): { usernames: string[]; names: string[] } {
  const usernames = new Set<string>()
  const names = new Set<string>()
  for (const m of content.matchAll(MENTION)) {
    if (m[1]) names.add(m[1].trim().replace(/\s+/g, ' ').toLowerCase())
    // Otherwise the username alternative matched. A full stop after a
    // mention is punctuation.
    else usernames.add(m[2].toLowerCase().replace(/[._-]+$/, ''))
  }
  return { usernames: [...usernames], names: [...names] }
}

/** The people a comment names: by username, or by a full name only one person has. */
async function mentionedPeople(content: string, tx: typeof sql): Promise<string[]> {
  const { usernames, names } = mentionedNames(content)
  const byUsername = usernames.length
    ? await tx`select row_id from person where not built_in and enabled and lower(username) in ${tx(usernames)}`
    : []
  const byName = names.length
    ? await tx`
        select min(row_id) as row_id from person
        where not built_in and enabled and lower(regexp_replace(trim(full_name), '\\s+', ' ', 'g')) in ${tx(names)}
        group by lower(regexp_replace(trim(full_name), '\\s+', ' ', 'g')) having count(*) = 1`
    : []
  return [...new Set([...byUsername, ...byName].map((r) => String(r.row_id)))]
}

const controller: TableController = {
  table: 'Comment',
  hooks: {
    // #507: a comment is about a row, so only someone who may open that row
    // can comment on it — otherwise a mention would hand others a link to a
    // row the commenter was never shown. ref_table, ref_name and content are
    // required columns, so every comment that reaches a hook has all three.
    // #1498: Act as Undo retiring a comment the session made shows no one anything, so it needs no read of the row.
    validate: async (ctx) => {
      if (ctx.undo) return
      await getDoc(String(ctx.row.ref_table), String(ctx.row.ref_name), ctx.user)
      await (ctx.isNew ? checkNewComment(ctx) : checkEditedComment(ctx))
    },
    after_insert: async (ctx) => settleNewComment(ctx, await mentionedPeople(String(ctx.row.content), ctx.tx)),
    on_trash: checkDeletedComment,
  },
}

export default controller
