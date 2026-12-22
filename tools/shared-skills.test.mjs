// #1648: client repositories inherit the platform's shared Claude skills with each platform version.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertSharedSkillsUnedited, editedSharedSkills, SHARED_SKILLS, SharedSkillsError, skillsRepositoryFor, syncSharedSkills, SKILLS_RECORD } from './shared-skills.mjs'

const platformRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** A platform whose .claude/skills/ links a made-up skill in from .agents/skills/, as the real ones are, and a client repository. */
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'shared-skills-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const platform = join(dir, 'platform')
  const real = join(platform, '.agents', 'skills', 'made-up-skill')
  mkdirSync(join(real, 'references'), { recursive: true })
  writeFileSync(join(real, 'SKILL.md'), '---\nname: made-up-skill\n---\nOne.\n')
  writeFileSync(join(real, 'references', 'more.md'), 'more one')
  mkdirSync(join(platform, '.claude', 'skills', 'platform-only'), { recursive: true })
  writeFileSync(join(platform, '.claude', 'skills', 'platform-only', 'SKILL.md'), 'platform only')
  symlinkSync(join('..', '..', '.agents', 'skills', 'made-up-skill'), join(platform, '.claude', 'skills', 'made-up-skill'))
  const repo = join(dir, 'acme-apps')
  mkdirSync(join(repo, '.featherbase'), { recursive: true })
  mkdirSync(join(repo, '.claude', 'skills', 'acme-own'), { recursive: true })
  writeFileSync(join(repo, '.claude', 'skills', 'acme-own', 'SKILL.md'), 'ours')
  const sync = (skills = ['made-up-skill'], commit = 'abc1234') => syncSharedSkills({ platform, repo, skills, commit })
  const skill = (...parts) => join(repo, '.claude', 'skills', ...parts)
  const record = () => JSON.parse(readFileSync(join(repo, '.featherbase', SKILLS_RECORD), 'utf8'))
  return { platform, real, repo, sync, skill, record }
}

const refused = (pattern) => (error) => error instanceof SharedSkillsError && pattern.test(error.message)

test('a listed skill is copied as real files, with the platform commit and each file\'s checksum; the client\'s own skills are untouched', (t) => {
  const { repo, sync, skill, record } = setup(t)
  assert.deepEqual(sync(), { copied: ['made-up-skill'], removed: [] })
  assert.ok(lstatSync(skill('made-up-skill')).isDirectory() && !lstatSync(skill('made-up-skill')).isSymbolicLink())
  assert.equal(readFileSync(skill('made-up-skill', 'references', 'more.md'), 'utf8'), 'more one')
  assert.ok(!existsSync(skill('platform-only')))
  assert.equal(readFileSync(skill('acme-own', 'SKILL.md'), 'utf8'), 'ours')
  const written = record()
  assert.equal(written.platformCommit, 'abc1234')
  assert.deepEqual(Object.keys(written.skills['made-up-skill'].files), ['SKILL.md', 'references/more.md'])
  assert.match(written.skills['made-up-skill'].files['SKILL.md'], /^[0-9a-f]{64}$/)
  assert.deepEqual(editedSharedSkills(repo), [])
})

test('packing again at a new commit brings the new version, and a file the platform removed goes', (t) => {
  const { real, sync, skill, record } = setup(t)
  sync()
  writeFileSync(join(real, 'SKILL.md'), '---\nname: made-up-skill\n---\nTwo.\n')
  rmSync(join(real, 'references'), { recursive: true })
  sync(['made-up-skill'], 'def5678')
  assert.match(readFileSync(skill('made-up-skill', 'SKILL.md'), 'utf8'), /Two/)
  assert.ok(!existsSync(skill('made-up-skill', 'references')))
  assert.equal(record().platformCommit, 'def5678')
})

test('an inherited skill edited by hand is named by the check, and packing again does not overwrite it', (t) => {
  const { repo, sync, skill } = setup(t)
  sync()
  writeFileSync(skill('made-up-skill', 'SKILL.md'), 'changed here')
  writeFileSync(skill('made-up-skill', 'extra.md'), 'added here')
  rmSync(skill('made-up-skill', 'references', 'more.md'))
  assert.deepEqual(editedSharedSkills(repo), [
    '.claude/skills/made-up-skill/SKILL.md was changed',
    '.claude/skills/made-up-skill/extra.md was added',
    '.claude/skills/made-up-skill/references/more.md was removed',
  ])
  assert.throws(() => sync(), refused(/\.claude\/skills\/made-up-skill\/SKILL\.md was changed.*made-up-skill comes from Featherbase \(abc1234\): change it there, then run pnpm apps:pack .*\.featherbase again/s))
  assert.equal(readFileSync(skill('made-up-skill', 'SKILL.md'), 'utf8'), 'changed here')
})

test('a folder of a listed name the platform did not put there is refused, not overwritten', (t) => {
  const { repo, sync, skill } = setup(t)
  mkdirSync(skill('made-up-skill'))
  writeFileSync(skill('made-up-skill', 'SKILL.md'), 'the client\'s own')
  assert.throws(() => sync(), refused(/\.claude\/skills\/made-up-skill is the repository's own, not one the platform put there.*rename it/s))
  assert.equal(readFileSync(skill('made-up-skill', 'SKILL.md'), 'utf8'), 'the client\'s own')
  assert.ok(!existsSync(join(repo, '.featherbase', SKILLS_RECORD)))
})

test('a skill that leaves the list is removed when unedited, and refused when edited', (t) => {
  {
    const { sync, skill, record } = setup(t)
    sync()
    assert.deepEqual(sync([]), { copied: [], removed: ['made-up-skill'] })
    assert.ok(!existsSync(skill('made-up-skill')))
    assert.deepEqual(record().skills, {})
    assert.ok(existsSync(skill('acme-own', 'SKILL.md')))
  }
  {
    const { sync, skill } = setup(t)
    sync()
    writeFileSync(skill('made-up-skill', 'SKILL.md'), 'changed here')
    assert.throws(() => sync([]), refused(/made-up-skill is no longer shared by the platform, but \.claude\/skills\/made-up-skill\/SKILL\.md was changed here/))
    assert.ok(existsSync(skill('made-up-skill', 'SKILL.md')))
  }
})

test('a listed skill the platform does not have is refused', (t) => {
  const { sync } = setup(t)
  assert.throws(() => sync(['no-such-skill']), refused(/the shared skill no-such-skill is not in the platform's \.claude\/skills\//))
})

test('the skills go to the repository whose .featherbase/ is packed, and nowhere for another folder', () => {
  assert.equal(skillsRepositoryFor('/work/acme-apps/.featherbase'), '/work/acme-apps')
  assert.equal(skillsRepositoryFor('/work/acme-apps/.featherbase/'), '/work/acme-apps')
  assert.equal(skillsRepositoryFor('/tmp/packed'), undefined)
})

test('every shared skill is a folder of the platform with a SKILL.md', () => {
  assert.ok(SHARED_SKILLS.length > 0)
  for (const name of SHARED_SKILLS) {
    const folder = join(platformRoot, '.claude', 'skills', name)
    assert.ok(statSync(folder).isDirectory(), `${name} is a folder`)
    assert.ok(statSync(join(folder, 'SKILL.md')).isFile(), `${name} has a SKILL.md`)
  }
})

test('a skill name that is not a plain folder name is refused, and nothing outside .claude/skills is deleted', (t) => {
  const { repo, sync } = setup(t)
  sync()
  mkdirSync(join(repo, 'src'))
  writeFileSync(join(repo, 'src', 'keep.ts'), 'keep')
  const record = JSON.parse(readFileSync(join(repo, '.featherbase', SKILLS_RECORD), 'utf8'))
  record.skills['../../src'] = { files: { 'keep.ts': '0'.repeat(64) } }
  writeFileSync(join(repo, '.featherbase', SKILLS_RECORD), JSON.stringify(record))
  assert.throws(() => sync(), refused(/names a skill "\.\.\/\.\.\/src", which is not a folder name/))
  assert.throws(() => assertSharedSkillsUnedited(repo), refused(/not a folder name/))
  assert.throws(() => sync(['../escape']), refused(/names a skill "\.\.\/escape", which is not a folder name/))
  assert.equal(readFileSync(join(repo, 'src', 'keep.ts'), 'utf8'), 'keep')
})

test('a record that cannot be read, as after a merge conflict, says how out, and packing rebuilds it when the skills are the platform\'s', (t) => {
  const { repo, sync, skill, record } = setup(t)
  sync()
  writeFileSync(join(repo, '.featherbase', SKILLS_RECORD), '<<<<<<< ours\n{}\n=======\n{}\n>>>>>>> theirs\n')
  assert.throws(() => assertSharedSkillsUnedited(repo), refused(/shared-skills\.json could not be read.*resolve the conflict in it, or run pnpm apps:pack .*\.featherbase again: it is written anew when the skills are as the platform has them/s))
  assert.deepEqual(sync(), { copied: ['made-up-skill'], removed: [] })
  assert.deepEqual(Object.keys(record().skills), ['made-up-skill'])
  // Edited by hand as well: packing cannot tell, so it refuses.
  writeFileSync(join(repo, '.featherbase', SKILLS_RECORD), 'not json')
  writeFileSync(skill('made-up-skill', 'SKILL.md'), 'changed here')
  assert.throws(() => sync(), refused(/could not be read.*differs from the platform's/s))
})

test('a file keeps its mode, so a script stays runnable', (t) => {
  const { real, sync, skill } = setup(t)
  writeFileSync(join(real, 'run.sh'), '#!/bin/sh\n')
  chmodSync(join(real, 'run.sh'), 0o755)
  sync()
  assert.equal(statSync(skill('made-up-skill', 'run.sh')).mode & 0o777, 0o755)
})

test('apps:pack checks the skills before it packs: a refusal changes nothing', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'shared-skills-pack-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const own = join(dir, '.claude', 'skills', SHARED_SKILLS[0])
  mkdirSync(own, { recursive: true })
  writeFileSync(join(own, 'SKILL.md'), 'the repository\'s own')
  mkdirSync(join(dir, '.featherbase'))
  writeFileSync(join(dir, '.featherbase', 'featherbase-sdk.tgz'), 'the old tarball')
  const run = spawnSync(process.execPath, [join(platformRoot, 'tools', 'pack-app-packages.mjs'), join(dir, '.featherbase')], { encoding: 'utf8' })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /is the repository's own/)
  assert.deepEqual(readdirSync(join(dir, '.featherbase')), ['featherbase-sdk.tgz'])
  assert.equal(readFileSync(join(dir, '.featherbase', 'featherbase-sdk.tgz'), 'utf8'), 'the old tarball')
})
