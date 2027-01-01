// #2013: what a person may do is asked many times in one request (a list asked for the caller's roles seven times), and
// the answer is the same each time. Inside `rememberingRights` each such question goes to the database once.
//
// It is one request's, never the server's: the next request asks again, so a role given or taken counts there. And it
// ends the moment the request itself may have changed a right: from then on everything is asked again, every time, until
// the request is over. Not only once more, because the change may still be rolled back, or not yet be seen by a read on
// another connection, and an answer kept from in between would be wrong later.
import { AsyncLocalStorage } from 'node:async_hooks'
import { tracingChannel } from 'node:diagnostics_channel'
import { isOurs, type PublishedQuery } from './query-count'
import { viewingAs } from './view-as-context'

/** Every Table the remembered answers are read from. */
export const RIGHTS_TABLES: readonly string[] = ['has_role', 'role', 'person', 'service_account', 'single_value', 'installed_app',
  'app_role_binding', 'app_role_from_org_chart', 'org_chart_role_rule', 'permission', 'permission_column', 'data_scope',
  'table_def', 'column_def']

interface Remembered {
  answers: Map<string, Promise<unknown>>
  /** Until the request may have changed a right, or has ended. */
  holds: boolean
  /** The call this one was made inside of: an agent's call makes others. Each remembers its own. */
  outer?: Remembered
}
const request = new AsyncLocalStorage<Remembered>()

export async function rememberingRights<T>(work: () => Promise<T>): Promise<T> {
  const own: Remembered = { answers: new Map(), holds: true, outer: request.getStore() }
  try { return await request.run(own, work) }
  // What it started and did not wait for lives on, and must not answer from it.
  finally { own.holds = false }
}

/** For a check made again on purpose, after a wait in which someone else may have taken a right away: what was answered
 *  before it is dropped, and the request remembers from here. */
export function askRightsAgain(): void {
  request.getStore()?.answers.clear()
}

/** `key` names the question and whom it is about. Whoever is viewed or acted as is part of it too. */
export function rightsOnce<T>(key: string, read: () => Promise<T>): Promise<T> {
  const own = request.getStore()
  if (!own?.holds) return read()
  const asked = JSON.stringify([viewingAs(), key])
  let answer = own.answers.get(asked) as Promise<T> | undefined
  if (!answer) {
    answer = read()
    own.answers.set(asked, answer)
    // A failed read is not remembered: the next caller asks again.
    answer.catch(() => own.answers.delete(asked))
  }
  return answer
}

// Seen in the statements themselves, so that no write has to say it changed a right: a save, an app, plain SQL.
const CHANGES_ROWS_AT_MOST = /^(?:\s|--.*\n|\/\*[\s\S]*?\*\/)*(?:select|with|insert|update|delete|begin|commit|rollback|savepoint|release|set|show|lock)\b/i
const WRITES_A_RIGHT = new RegExp(
  `\\b(?:insert\\s+into|update|delete\\s+from|merge\\s+into)\\s+(?:only\\s+)?(?:"?\\w+"?\\.)?"?(?:${RIGHTS_TABLES.join('|')})"?(?![\\w"])`, 'i')

/** Whether a statement may change what someone may do. One of a kind not known here (a change of a Table's shape, a
 *  function called) may. */
export function mayChangeRights(statement: string): boolean {
  return !CHANGES_ROWS_AT_MOST.test(statement) || WRITES_A_RIGHT.test(statement)
}

tracingChannel<PublishedQuery, PublishedQuery>('postgres:query').subscribe({
  start(published) {
    let own = request.getStore()
    if (!own || !isOurs(published) || !mayChangeRights(published.query ?? '')) return
    for (; own; own = own.outer) own.holds = false
  },
  end() {},
  asyncStart() {},
  asyncEnd() {},
  error() {},
})
