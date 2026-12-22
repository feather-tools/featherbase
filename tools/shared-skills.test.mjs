// #1648: client repositories inherit the platform's shared Claude skills with each platform version.
import assert from 'node:assert/strict'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { editedSharedSkills, SharedSkillsError, skillsRepositoryFor, syncSharedSkills, SKILLS_RECORD } from './shared-skills.mjs'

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
