/**
 * What a database change says about itself (#1887): two lines among the comments at the top of its file, in words the
 * owner of a site can read. The update job (client-update.mjs) decides by them what may go live unattended.
 *
 *   -- Changes: Tags can be renamed in one place.
 *   -- Can be undone: no. The version before can't add a tag any more.
 *
 * "Can be undone: yes" means: the version before still works on the changed database, and nothing is lost.
 * A line may run on over the next comment lines, up to an empty one. A .ts file writes // for --.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOW = `Say at the top of the file what it changes and whether it can be undone, for the owner of a site to read:
  -- Changes: Tags can be renamed in one place.
  -- Can be undone: no. The version before can't add a tag any more.
"yes" means: the version before still works afterwards, and nothing is lost. Give the reason either way.`

/** What a "yes" can't be true of, as far as the SQL shows. */
const TAKES_AWAY = [
  [/\bdrop\s+(?!not\s+null|default|trigger|function|index)/i, 'drops something'],
  [/\brename\b/i, 'renames something'],
  [/\b(delete\s+from|truncate)\b/i, 'deletes rows'],
  [/\balter\s+(column\s+)?\S+\s+(set\s+data\s+)?type\b/i, "changes a column's type"],
  [/\bset\s+not\s+null\b|\badd\s+(column\s+)?(if\s+not\s+exists\s+)?\S+(?![^,;]*\bdefault\b)[^,;]*\bnot\s+null\b/i, 'makes a column required, which the version before does not fill'],
]

/** { changes, undo: true | false, why } as the file says it; null when it does not say both. */
export function readNote(text) {
  const said = {}
  let key = null
  for (const line of text.split('\n')) {
    const comment = /^\s*(?:--|\/\/)\s?(.*)$/.exec(line)
    if (!comment) break
    const words = comment[1].trim()
    const starts = /^(Changes|Can be undone):\s*(.*)$/.exec(words)
    if (starts) { key = starts[1]; said[key] = starts[2] }
    else if (!words) key = null
    else if (key) said[key] += ` ${words}`
  }
  const undo = /^(yes|no)\b[.,:;]?\s*(.*)$/i.exec(said['Can be undone'] ?? '')
  if (!said.Changes?.trim() || !undo?.[2]) return null
  return { changes: said.Changes.trim(), undo: undo[1].toLowerCase() === 'yes', why: undo[2][0].toUpperCase() + undo[2].slice(1) }
}

/** Why the file may not be added as it is; null when it may. */
export function noteProblem(file, text) {
  const note = readNote(text)
  if (!note) return `${file} does not say whether it can be undone. ${HOW}`
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(--|\/\/).*$/gm, '')
  const takesAway = note.undo && TAKES_AWAY.find(([sql]) => sql.test(code))
  return takesAway ? `${file} says it can be undone, but it ${takesAway[1]}. Say "no": a site's owner is then asked before it goes live.` : null
}

export const migrationNames = (folder) => readdirSync(folder).filter((file) => /\.(sql|ts)$/.test(file)).sort()

/** The files with a problem, and those from before the rule that say nothing. */
export function checkFolder(folder) {
  const silent = [], problems = []
  for (const file of migrationNames(folder)) {
    const text = readFileSync(join(folder, file), 'utf8')
    const problem = noteProblem(file, text)
    if (problem) (readNote(text) ? problems : silent).push(problem)
  }
  return { silent, problems }
}
