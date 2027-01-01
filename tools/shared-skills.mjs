/**
 * The platform's shared Claude skills, inherited by client repositories with
 * each platform version (#1648).
 *
 * A shared skill is edited only here, in the platform's .claude/skills/. The
 * step a client repository runs when it moves its platform pin,
 *
 *   pnpm apps:pack <repo>/.featherbase
 *
 * also copies each skill SHARED_SKILLS names into <repo>/.claude/skills/<name>/,
 * as real files (a link here is followed), and writes .featherbase/shared-skills.json:
 * the platform commit and each file's checksum. The client commits both, so
 * whoever pulls has the skills, cloud sessions included.
 *
 * The repository's own skills are never touched. A folder of a listed name
 * that the record does not name is the repository's own, and is refused, not
 * overwritten. A skill that leaves the list is removed when unedited. An
 * inherited skill changed by hand is refused, by packing and by the check
 * start and the image build run (assertOneInstall in tools/dev.mjs), naming
 * the file.
 *
 * Plain Node with no dependencies: the image build copies it beside dev.mjs.
 */
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

/**
 * The skills a client repository inherits: folder names in the platform's
 * .claude/skills/. Only skills useful to someone building packages; a skill
 * about the platform's own process stays here.
 */
export const SHARED_SKILLS = [
  // Explaining a change to its owner (owner, 22-Dec-2026): SKILL.md and big-changes.md.
  'explain-diff',
  // Building and reviewing a change, UX then DevX (owner, 28-Dec-2026): the same for an app as for the platform.
  'guided-ux-devx-build',
  'ux-devx-review',
  'feather-code-review',
  // Making and changing an app (#1983): the SDK's own guide, which npm also installs with it (packages/sdk/agent).
  'featherbase-app',
]

/** The record of what was inherited, beside the packed packages. */
export const SKILLS_RECORD = 'shared-skills.json'

export class SharedSkillsError extends Error {}

const SKILLS = join('.claude', 'skills')
const shown = (name, file = '') => ['.claude/skills', name, file].filter(Boolean).join('/')
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const pack = (repo) => `pnpm apps:pack ${join(repo, '.featherbase')}`

/** A skill is a folder of .claude/skills/, named plainly: never a path that leaves it. */
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
function assertPlain(name, where) {
  if (typeof name !== 'string' || !PLAIN.test(name) || name.includes('..'))
    throw new SharedSkillsError(`${where} names a skill ${JSON.stringify(name)}, which is not a folder name: nothing was changed`)
}

/** Every file under `folder`, as sorted '/'-paths, following links (statSync). */
function filesOf(folder, under = '') {
  const out = []
  let names
  try { names = readdirSync(folder).sort() } catch (error) { throw new SharedSkillsError(`${folder} could not be read: ${error.message}`) }
  for (const name of names) {
    if (name === '.DS_Store') continue
    const path = join(folder, name)
    const inside = under ? `${under}/${name}` : name
    let stat
    try { stat = statSync(path) } catch (error) { throw new SharedSkillsError(`${path} could not be read: ${error.message}`) }
    if (stat.isDirectory()) out.push(...filesOf(path, inside))
    else out.push(inside)
  }
  return out
}

/** The record, or { unreadable } when it cannot be read (a merge conflict in it, say). */
function readRecord(repo) {
  const file = join(repo, '.featherbase', SKILLS_RECORD)
  if (!existsSync(file)) return { platformCommit: null, skills: {} }
  let record
  try { record = JSON.parse(readFileSync(file, 'utf8')) } catch (error) {
    return { platformCommit: null, skills: {}, unreadable: `.featherbase/${SKILLS_RECORD} could not be read (${error.message})` }
  }
  const skills = record.skills && typeof record.skills === 'object' ? record.skills : {}
  for (const name of Object.keys(skills)) assertPlain(name, `.featherbase/${SKILLS_RECORD}`)
  return { platformCommit: record.platformCommit ?? null, skills }
}

/** How each inherited skill differs from what the record says was copied: one line per file. */
function differences(repo, name, recorded) {
  const folder = join(repo, SKILLS, name)
  if (!existsSync(folder)) return [`${shown(name)} was removed`]
  const want = recorded.files ?? {}
  const have = filesOf(folder)
  const lines = []
  for (const file of [...new Set([...Object.keys(want), ...have])].sort()) {
    if (!Object.hasOwn(want, file)) lines.push(`${shown(name, file)} was added`)
    else if (!have.includes(file)) lines.push(`${shown(name, file)} was removed`)
    else if (digest(join(folder, file)) !== want[file]) lines.push(`${shown(name, file)} was changed`)
  }
  return lines
}

/** A folder's files and their checksums. */
function filesWithDigests(folder) {
  return Object.fromEntries(filesOf(folder).map((file) => [file, digest(join(folder, ...file.split('/')))]))
}

/** Every inherited skill file changed, added or removed by hand. */
export function editedSharedSkills(repo) {
  const { skills, unreadable } = readRecord(repo)
  if (unreadable) return [unreadable]
  return Object.keys(skills).sort().flatMap((name) => differences(repo, name, skills[name]))
}

const changeIt = (name, commit, repo) =>
  `${name} comes from Featherbase (${commit ?? 'an unknown commit'}): change it there, then run ${pack(repo)} again. To keep your change instead, copy the skill to a name of your own and restore this one (git checkout ${shown(name)})`

const unreadableHelp = (unreadable, repo) =>
  `${unreadable}: resolve the conflict in it, or run ${pack(repo)} again: it is written anew when the skills are as the platform has them`

/** The check start and the image build run: refuses an inherited skill edited by hand. */
export function assertSharedSkillsUnedited(repo) {
  const { platformCommit, skills, unreadable } = readRecord(repo)
  if (unreadable) throw new SharedSkillsError(unreadableHelp(unreadable, repo))
  const edited = Object.keys(skills).sort().map((name) => [name, differences(repo, name, skills[name])]).filter(([, lines]) => lines.length)
  if (edited.length)
    throw new SharedSkillsError(edited.map(([name, lines]) => `${lines.join(', ')}. ${changeIt(name, platformCommit, repo)}`).join('\n'))
}

/** The client repository a packed folder belongs to: the folder holding .featherbase/. */
export function skillsRepositoryFor(output) {
  const folder = resolve(output)
  return basename(folder) === '.featherbase' ? dirname(folder) : undefined
}

/**
 * What a sync of the repository's inherited skills to the platform's `skills`
 * would do, or every reason it cannot: nothing is written here, so apps:pack
 * checks this before it replaces any tarball.
 */
export function planSharedSkills({ platform, repo, skills = SHARED_SKILLS }) {
  for (const name of skills) assertPlain(name, 'The platform\'s shared skills list')
  const before = readRecord(repo)
  const problems = []
  if (before.unreadable) {
    // Rebuilt from what is there: a listed skill exactly as the platform has it was inherited.
    for (const name of skills) {
      const from = join(platform, SKILLS, name)
      const to = join(repo, SKILLS, name)
      if (!existsSync(to) || !existsSync(from)) continue
      if (JSON.stringify(filesWithDigests(to)) === JSON.stringify(filesWithDigests(from))) before.skills[name] = { files: filesWithDigests(to) }
      else problems.push(`${before.unreadable}, and ${shown(name)} differs from the platform's: resolve the conflict in it, or remove ${shown(name)} if it is the platform's, then pack again`)
    }
  }
  const has = (name) => Object.hasOwn(before.skills, name)
  for (const name of skills) {
    const from = join(platform, SKILLS, name)
    if (!existsSync(from) || !statSync(from).isDirectory()) problems.push(`the shared skill ${name} is not in the platform's .claude/skills/ (${from})`)
    else if (!has(name) && existsSync(join(repo, SKILLS, name)) && !problems.some((p) => p.includes(shown(name))))
      problems.push(`${shown(name)} is the repository's own, not one the platform put there, and the platform now shares a skill of that name: rename it, then pack again`)
    else if (has(name)) {
      const lines = differences(repo, name, before.skills[name]).filter((line) => !line.endsWith(`${shown(name)} was removed`))
      if (lines.length) problems.push(`${lines.join(', ')}. ${changeIt(name, before.platformCommit, repo)}`)
    }
  }
  const leaving = Object.keys(before.skills).filter((name) => !skills.includes(name)).sort()
  for (const name of leaving) {
    const lines = differences(repo, name, before.skills[name]).filter((line) => !line.endsWith(`${shown(name)} was removed`))
    if (lines.length) problems.push(`${name} is no longer shared by the platform, but ${lines.map((line) => `${line} here`).join(', ')}: remove ${shown(name)}, or rename it to keep it as the repository's own`)
  }
  if (problems.length) throw new SharedSkillsError(problems.join('\n'))
  return { platform, repo, skills: [...skills], leaving }
}

/** Carry out a plan: copy each skill as files, remove the ones leaving, write the record. */
export function applySharedSkills({ platform, repo, skills, leaving }, commit = null) {
  const record = { platformCommit: commit, skills: {} }
  for (const name of skills) {
    const from = join(platform, SKILLS, name)
    const to = join(repo, SKILLS, name)
    rmSync(to, { recursive: true, force: true })
    const files = {}
    for (const file of filesOf(from)) {
      const source = join(from, ...file.split('/'))
      const target = join(to, ...file.split('/'))
      mkdirSync(dirname(target), { recursive: true })
      // The contents, never a link: a link's target is a path in the platform's checkout. The mode too, so a script stays runnable.
      writeFileSync(target, readFileSync(source))
      chmodSync(target, statSync(source).mode & 0o777)
      files[file] = digest(target)
    }
    record.skills[name] = { files }
  }
  for (const name of leaving) rmSync(join(repo, SKILLS, name), { recursive: true, force: true })
  mkdirSync(join(repo, '.featherbase'), { recursive: true })
  writeFileSync(join(repo, '.featherbase', SKILLS_RECORD), `${JSON.stringify(record, null, 2)}\n`)
  return { copied: [...skills], removed: leaving }
}

/** Bring the repository's inherited skills to the platform's `skills`: nothing is written unless every skill can be. */
export function syncSharedSkills({ platform, repo, skills = SHARED_SKILLS, commit = null }) {
  return applySharedSkills(planSharedSkills({ platform, repo, skills }), commit)
}
