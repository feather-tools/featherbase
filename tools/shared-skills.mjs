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
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

/**
 * The skills a client repository inherits: folder names in the platform's
 * .claude/skills/. Only skills useful to someone building packages; a skill
 * about the platform's own process stays here.
 */
export const SHARED_SKILLS = [
  // Explaining a change to its owner (owner, 22-Dec-2026): SKILL.md and big-changes.md.
  'explain-diff',
]

/** The record of what was inherited, beside the packed packages. */
export const SKILLS_RECORD = 'shared-skills.json'

export class SharedSkillsError extends Error {}

const SKILLS = join('.claude', 'skills')
const shown = (name, file = '') => ['.claude/skills', name, file].filter(Boolean).join('/')
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** Every file under `folder`, as sorted '/'-paths, following links (statSync). */
function filesOf(folder, under = '') {
  const out = []
  for (const name of readdirSync(folder).sort()) {
    if (name === '.DS_Store') continue
    const path = join(folder, name)
    const inside = under ? `${under}/${name}` : name
    if (statSync(path).isDirectory()) out.push(...filesOf(path, inside))
    else out.push(inside)
  }
  return out
}

function readRecord(repo) {
  const file = join(repo, '.featherbase', SKILLS_RECORD)
  if (!existsSync(file)) return { platformCommit: null, skills: {} }
  try {
    const record = JSON.parse(readFileSync(file, 'utf8'))
    return { platformCommit: record.platformCommit ?? null, skills: record.skills ?? {} }
  } catch (error) {
    throw new SharedSkillsError(`.featherbase/${SKILLS_RECORD} could not be read: ${error.message}. Run pnpm apps:pack ${join(repo, '.featherbase')} again`)
  }
}

/** How each inherited skill differs from what the record says was copied: one line per file. */
function differences(repo, name, recorded) {
  const folder = join(repo, SKILLS, name)
  if (!existsSync(folder)) return [`${shown(name)} was removed`]
  const want = recorded.files ?? {}
  const have = filesOf(folder)
  const lines = []
  for (const file of [...new Set([...Object.keys(want), ...have])].sort()) {
    if (!(file in want)) lines.push(`${shown(name, file)} was added`)
    else if (!have.includes(file)) lines.push(`${shown(name, file)} was removed`)
    else if (digest(join(folder, file)) !== want[file]) lines.push(`${shown(name, file)} was changed`)
  }
  return lines
}

/** Every inherited skill file changed, added or removed by hand. */
export function editedSharedSkills(repo) {
  const { skills } = readRecord(repo)
  return Object.keys(skills).sort().flatMap((name) => differences(repo, name, skills[name]))
}

const changeIt = (name, commit, repo) =>
  `${name} comes from Featherbase (${commit ?? 'an unknown commit'}): change it there, then run pnpm apps:pack ${join(repo, '.featherbase')} again. To keep your change instead, copy the skill to a name of your own`

/** The check start and the image build run: refuses an inherited skill edited by hand. */
export function assertSharedSkillsUnedited(repo) {
  const { platformCommit, skills } = readRecord(repo)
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
 * Bring the repository's inherited skills to the platform's `skills`. Nothing
 * is written unless every skill can be: each refusal is found first.
 */
export function syncSharedSkills({ platform, repo, skills = SHARED_SKILLS, commit = null }) {
  const before = readRecord(repo)
  const problems = []
  for (const name of skills) {
    const from = join(platform, SKILLS, name)
    if (!existsSync(from) || !statSync(from).isDirectory()) problems.push(`the shared skill ${name} is not in the platform's .claude/skills/ (${from})`)
    else if (!(name in before.skills) && existsSync(join(repo, SKILLS, name)))
      problems.push(`${shown(name)} is the repository's own, not one the platform put there, and the platform now shares a skill of that name: rename it, then pack again`)
    else if (name in before.skills) {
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

  const record = { platformCommit: commit, skills: {} }
  for (const name of skills) {
    const from = join(platform, SKILLS, name)
    const to = join(repo, SKILLS, name)
    rmSync(to, { recursive: true, force: true })
    const files = {}
    for (const file of filesOf(from)) {
      const target = join(to, ...file.split('/'))
      mkdirSync(dirname(target), { recursive: true })
      // The contents, never a link: a link's target is a path in the platform's checkout.
      writeFileSync(target, readFileSync(join(from, ...file.split('/'))))
      files[file] = digest(target)
    }
    record.skills[name] = { files }
  }
  for (const name of leaving) rmSync(join(repo, SKILLS, name), { recursive: true, force: true })
  mkdirSync(join(repo, '.featherbase'), { recursive: true })
  writeFileSync(join(repo, '.featherbase', SKILLS_RECORD), `${JSON.stringify(record, null, 2)}\n`)
  return { copied: [...skills], removed: leaving }
}
