import { resolve } from 'node:path'
import { describe, expect, vi } from 'vitest'
import { test } from './pg-test'
import { sql } from '../src/db'
import { discoverPackages, installedPackageDifference, notRunningMessage, notRunningReason } from '../src/runtime-packages'
import { activateInstalledApp, installApp, type AppManifest, listInstalledApps, registerApp, setAppEnabled, suspendRuntimeApp, uninstallApp, whyAppNotRunning } from '../src/apps'
import { ownDisplayName } from '../src/people-directory'
import { installedAppsAtStart } from '../src/release-preflight'
import { REPAIRS } from './made-up-app'
import { Repairs } from './repairs-world'

const repairsVersion = REPAIRS.version.replaceAll('.', '\\.')

// #912: an install made elsewhere starts here, and an app that cannot run
// says why. Synthetic rows; Repairs is only the package that is at hand.
const repairs = resolve('../..', 'test-apps/repairs')

describe('an installed app that is not running here (#912)', () => {
  test('each difference has its own reason and fix', () => {
    expect(notRunningMessage('demo', '1.0.0', 'files')).toMatch(/files changed.*same version.*install-app demo/)
    expect(notRunningMessage('demo', '1.0.0', 'manifest')).toMatch(/featherbase\.json changed.*new version/)
    expect(notRunningMessage('demo', '1.0.0', 'version', '2.0.0')).toMatch(/this server has demo 2\.0\.0/)
    expect(notRunningMessage('demo', '1.0.0', 'absent')).toMatch(/does not have its files.*FEATHERBASE_APP_PATHS/)
    expect(notRunningMessage('demo', '1.0.0', null)).toMatch(/starts working after the server restarts/)
  })

  test('the installed row is compared with the package this server loaded', async ({ admin }) => {
    await discoverPackages([repairs])
    expect(installedPackageDifference({ name: 'nothing_here', package_version: '1.0.0' })).toBe('absent')
    expect(installedPackageDifference({ name: 'repairs', package_version: '9.9.9' })).toBe('version')
    expect(notRunningReason({ name: 'repairs' })).toMatch(new RegExp(`this server has repairs ${repairsVersion}`))
    await admin.post('/api/install_app', { name: 'repairs' })
    const [row] = await sql`select * from installed_app where name = 'repairs'`
    expect(installedPackageDifference(row)).toBeNull()
    expect(installedPackageDifference({ ...row, artifact_digest: 'other', manifest: { name: 'repairs' } })).toBe('manifest')
    expect(await whyAppNotRunning('nothing_here')).toMatch(/nothing_here/)
  })

  test('activation answers false for what it must not start, true for what runs', async ({ admin }) => {
    await discoverPackages([repairs])
    expect(await activateInstalledApp('nothing_here')).toBe(false)
    await admin.post('/api/install_app', { name: 'repairs' })
    expect(await activateInstalledApp('repairs')).toBe(true)
    await setAppEnabled('repairs', false)
    expect(await activateInstalledApp('repairs')).toBe(false)
    expect((await listInstalledApps()).find(app => app.name === 'repairs')).toMatchObject({ enabled: false, active: false })
    await sql`update installed_app set enabled = true where name = 'repairs'`
    await discoverPackages([])
    expect(await activateInstalledApp('repairs')).toBe(false)
  })

  // An install or enable from another process (the installer, the app-code apply) writes the row while this server
  // runs. Switching it off here and on in the row is that: the database says enabled, this process has not wired it.
  test('an app installed or enabled by another process works at once, with no restart', async ({ admin, createUser }) => {
    const w = await new Repairs(REPAIRS.pinned(admin), async (o) => REPAIRS.pinned(await createUser(o))).setup()
    await setAppEnabled('repairs', false)
    await sql`update installed_app set enabled = true where name = 'repairs'`
    expect((await w.report()).row_id).toEqual(expect.any(String))
    expect((await listInstalledApps()).find(app => app.name === 'repairs')).toMatchObject({ active: true, recovery: null })
  })

  test('a changed app under the same version is refused with the reason and what to do, not a bare access refusal', async ({ admin, createUser }) => {
    const w = await new Repairs(REPAIRS.pinned(admin), async (o) => REPAIRS.pinned(await createUser(o))).setup()
    await setAppEnabled('repairs', false)
    await sql`update installed_app set enabled = true, artifact_digest = 'an-earlier-build' where name = 'repairs'`
    const { status, body } = await w.action('report', { title: 'Freezer alarm', details: 'It rings all night' }, 'Anjali', { attempt: true })
    expect(status).toBe(403)
    expect(body.error.message).not.toContain('Application access refused')
    expect(body.error.message).toMatch(new RegExp(`repairs ${repairsVersion}.*files changed.*same version`, 'i'))
    expect(body.error.message).toMatch(/new version|install-app repairs/)
    const listed = (await listInstalledApps()).find(app => app.name === 'repairs')
    expect(listed).toMatchObject({ active: false })
    expect(listed?.recovery).toMatch(/files changed.*same version/i)
  })

  // An app registered in code, not from a package: its jobs are its own,
  // with no package claim to check.
  test.for<[string, Partial<AppManifest>]>([
    ['with no jobs', {}],
    ['with a job', { scheduler_events: [{ method: 'code_app_sweep', cadence: 'hourly', handler: async () => {} }] }],
  ])('an installed code app %s that this process has not wired is started by the app list', async ([, extra], { admin: _a }) => {
    const name = `codeapp-${Date.now()}`
    registerApp({ name, ...extra })
    try {
      await installApp(name)
      suspendRuntimeApp(name)
      expect((await listInstalledApps()).find(app => app.name === name)).toMatchObject({ active: true, recovery: null })
    } finally {
      await uninstallApp(name).catch(() => {})
    }
  })

  test('a development server warns with the reason when an installed app changed under its version', async ({ admin }) => {
    await discoverPackages([repairs])
    await admin.post('/api/install_app', { name: 'repairs' })
    await sql`update installed_app set artifact_digest = 'an-earlier-build' where name = 'repairs'`
    vi.stubEnv('FEATHERBASE_APP_PATHS', JSON.stringify([repairs]))
    try {
      expect(await installedAppsAtStart('development')).toEqual([expect.stringMatching(new RegExp(`^WARNING: App repairs ${repairsVersion} is installed, but its files changed`))])
    } finally { vi.unstubAllEnvs() }
  })

  // #1178 (D4): an installed version older than the one on disk is an upgrade waiting to happen.
  test('a development server says which version it has when only a newer one is on disk', async ({ admin }) => {
    await discoverPackages([repairs])
    await admin.post('/api/install_app', { name: 'repairs' })
    await sql`update installed_app set package_version = '0.0.1' where name = 'repairs'`
    vi.stubEnv('FEATHERBASE_APP_PATHS', JSON.stringify([repairs]))
    try {
      expect(await installedAppsAtStart('development')).toEqual([expect.stringMatching(/^WARNING: App repairs 0\.0\.1 is installed, but this server has a newer version of repairs\. Upgrade it in Apps/)])
    } finally { vi.unstubAllEnvs() }
  })

  test("an app's context names its own caller: a person, a service account, or nobody", async ({ admin }) => {
    expect(await ownDisplayName(String(admin.user))).toEqual(expect.any(String))
    await sql`insert into service_account (row_id, label) values ('svc_bbbbbbbbbbbbbbbbbbbb', 'Nightly loader')`
    expect(await ownDisplayName('svc_bbbbbbbbbbbbbbbbbbbb')).toBe('Automation (Nightly loader)')
    expect(await ownDisplayName('psn_nobody')).toBe('Unnamed person')
  })
})
