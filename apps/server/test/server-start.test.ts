// The process side of src/index.ts: booting the HTTP server, and serving a
// built web app beside the API when the image ships one (apps/web/dist).
import { cpSync, mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { artifactDigest } from '../src/runtime-packages'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { describe, expect, vi } from 'vitest'
import { test } from './pg-test'
import { serveWebDist, startServer } from '../src/index'
import { sql } from '../src/db'
import { expectStatus } from './fixtures'
import { barAddress, composeRuntimeShell } from '../src/runtime-shell'
import { scenarioFor } from './scenario'

const scenario = scenarioFor(test, 'running-an-instance')

describe('booting the server', () => {
  test('it listens on the port it is given, answers the API, and syncs the recurring jobs into the queue', async () => {
    // The worker starts but must not tick inside this test.
    vi.stubEnv('JOB_POLL_MS', '600000')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await sql`delete from background_job where method = 'auto_email_reports' and job_status = 'queued'`
      const { port, stop } = await startServer(0)
      try {
        expect(port).toBeGreaterThan(0)
        expect(log.mock.calls.flat()).toContain(`server listening on :${port}`)
        const res = await fetch(`http://127.0.0.1:${port}/api/ping`)
        await expectStatus(res, 200)
        expect(await res.json()).toMatchObject({ message: 'pong' })
        // The Scheduled Job rows were synced into the queue on boot.
        const queued = await sql`select 1 from background_job where method = 'auto_email_reports' and job_status = 'queued'`
        expect(queued).toHaveLength(1)
      } finally {
        await stop()
      }
      await expect(fetch(`http://127.0.0.1:${port}/api/ping`)).rejects.toThrow()
    } finally {
      log.mockRestore()
      warn.mockRestore()
      vi.unstubAllEnvs()
    }
  })
})

// #1260 item 8: a deploy's SIGTERM drains the server. An open realtime
// socket is told the server is restarting (1012), so the page reconnects to
// the new server, and the socket does not hold the old one open.
describe('stopping the server', () => {
  test('a stop that comes while the server is still setting up its jobs, and already answers, is a drain too', async () => {
    vi.stubEnv('JOB_POLL_MS', '600000')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      let done = false, early: Promise<'drained' | 'cut'> | undefined
      const starting = startServer(0, (stop) => { expect(done).toBe(false); early = stop() }).then((started) => { done = true; return started })
      const { port } = await starting
      expect(await early).toBe('drained')
      await expect(fetch(`http://127.0.0.1:${port}/api/ping`)).rejects.toThrow()
    } finally {
      log.mockRestore()
      warn.mockRestore()
      vi.unstubAllEnvs()
    }
  })

  test('an open realtime socket is closed with 1012 and the stop does not wait on it', async ({ admin }) => {
    vi.stubEnv('JOB_POLL_MS', '600000')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { port, stop } = await startServer(0)
      const { default: WebSocket } = await import('ws')
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie: `sid=${admin.token}` } })
      const ready = new Promise<void>((resolve) => socket.on('message', (raw) => {
        if (String(raw).includes('"ready"')) resolve()
      }))
      const closed = new Promise<number>((resolve) => socket.on('close', (code) => resolve(code)))
      await ready
      const started = Date.now()
      expect(await stop()).toBe('drained')
      expect(await closed).toBe(1012)
      expect(Date.now() - started).toBeLessThan(3000)
    } finally {
      log.mockRestore()
      warn.mockRestore()
      vi.unstubAllEnvs()
    }
  })
})

describe('stopping the server while sockets misbehave', () => {
  test('a socket that never answers the close is dropped, a socket opening during the stop is refused, and the stop ends quickly', async ({ admin }) => {
    vi.stubEnv('JOB_POLL_MS', '600000')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { port, stop } = await startServer(0)
      const net = await import('node:net')
      // A raw upgrade that never answers the server's close frame.
      const raw = net.connect(port, '127.0.0.1')
      const upgraded = new Promise<void>((resolve) => raw.on('data', (chunk) => { if (String(chunk).startsWith('HTTP/1.1 101')) resolve() }))
      raw.write(['GET /ws HTTP/1.1', `Host: 127.0.0.1:${port}`, 'Upgrade: websocket', 'Connection: Upgrade',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version: 13', `Cookie: sid=${admin.token}`, '', ''].join('\r\n'))
      await upgraded
      const rawClosed = new Promise<void>((resolve) => raw.on('close', () => resolve()))
      const started = Date.now()
      const stopping = stop(5000)
      const { default: WebSocket } = await import('ws')
      const late = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie: `sid=${admin.token}` } })
      const lateOutcome = await new Promise<string>((resolve) => {
        late.on('open', () => resolve('opened'))
        late.on('error', () => resolve('refused'))
        late.on('unexpected-response', () => resolve('refused'))
      })
      expect(lateOutcome).toBe('refused')
      expect(await stopping).toBe('drained')
      await rawClosed
      expect(Date.now() - started).toBeLessThan(3000)
    } finally {
      log.mockRestore()
      warn.mockRestore()
      vi.unstubAllEnvs()
    }
  })
})

describe('stopping the server at its deadline', () => {
  test('a realtime socket still open when the deadline passes is dropped then, and the stop says it cut', async ({ admin }) => {
    vi.stubEnv('JOB_POLL_MS', '600000')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { port, stop } = await startServer(0)
      const net = await import('node:net')
      const raw = net.connect(port, '127.0.0.1')
      const upgraded = new Promise<void>((resolve) => raw.on('data', (chunk) => { if (String(chunk).startsWith('HTTP/1.1 101')) resolve() }))
      raw.write(['GET /ws HTTP/1.1', `Host: 127.0.0.1:${port}`, 'Upgrade: websocket', 'Connection: Upgrade',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version: 13', `Cookie: sid=${admin.token}`, '', ''].join('\r\n'))
      await upgraded
      const rawClosed = new Promise<void>((resolve) => raw.on('close', () => resolve()))
      const started = Date.now()
      // Shorter than the 1 s a socket gets to finish its close: the deadline drops it.
      expect(await stop(300)).toBe('cut')
      await rawClosed
      expect(Date.now() - started).toBeLessThan(1000)
    } finally {
      log.mockRestore()
      warn.mockRestore()
      vi.unstubAllEnvs()
    }
  })
})

describe('booting with a Data Source whose variable is unset', () => {
  test('the server starts and warns, naming the variable', async () => {
    vi.stubEnv('JOB_POLL_MS', '600000')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await sql`insert into data_source (row_id, engine, url_env) values ('boot-src', 'postgres', 'BOOT_UNSET_URL')`
    try {
      const { stop } = await startServer(0)
      await stop()
      expect(warn.mock.calls.flat().some((line) => String(line).startsWith('WARNING: BOOT_UNSET_URL is not set'))).toBe(true)
    } finally {
      warn.mockRestore()
      log.mockRestore()
      vi.unstubAllEnvs()
    }
  })
})

// #642 (E7): the boot-check repeats the release's refusal, so a server whose
// image lacks an installed, enabled app never starts serving without it.
describe('booting without an installed app', () => {
  test('the server refuses to start, naming the app and version', async () => {
    vi.stubEnv('FEATHERBASE_APP_PATHS', '[]')
    await sql`insert into installed_app (name, manifest, enabled, runtime_package, package_version, artifact_digest)
      values ('acme_board', ${sql.json({ name: 'acme_board' })}, true, true, '1.2.0', 'fingerprint-of-1.2.0')`
    try {
      await expect(startServer(0)).rejects.toThrow('App acme_board version 1.2.0 is installed and enabled, but this release does not ship it.')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  // A developer's server runs its apps from their source folders (init.sh), so
  // editing an app or switching branches changes its fingerprint. There the
  // server starts with the app unavailable, and says how to bring it back.
  test('a development server starts, warning with the fix for a developer machine', async () => {
    vi.stubEnv('JOB_POLL_MS', '600000')
    vi.stubEnv('FEATHERBASE_ENV', 'development')
    vi.stubEnv('FEATHERBASE_APP_PATHS', '[]')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await sql`insert into installed_app (name, manifest, enabled, runtime_package, package_version, artifact_digest)
      values ('acme_board', ${sql.json({ name: 'acme_board' })}, true, true, '1.2.0', 'fingerprint-of-1.2.0')`
    try {
      const { stop } = await startServer(0)
      await stop()
      expect(warn.mock.calls.flat()).toContain('WARNING: App acme_board version 1.2.0 is installed and enabled, but this server does not have it, so it is unavailable. On a developer machine, add the folder holding acme_board 1.2.0 to FEATHERBASE_APP_PATHS (init.sh sets it), or disable the app in Admin. A release refuses until it ships.')
    } finally {
      warn.mockRestore()
      log.mockRestore()
      vi.unstubAllEnvs()
    }
  })

  // Codex round 1 on #643: boot drops a version shipped twice with different files.
  test('two different artifacts for the installed version refuse the start, though one of them matches', async () => {
    const other = join(process.cwd(), '../../test-apps/other')
    const conflicting = mkdtempSync(join(process.cwd(), 'test/.b5-642-conflict-'))
    try {
      cpSync(other, conflicting, { recursive: true })
      writeFileSync(join(conflicting, 'client', 'extra.txt'), 'different files, same version')
      vi.stubEnv('FEATHERBASE_APP_PATHS', JSON.stringify([other, conflicting]))
      await sql`insert into installed_app (name, manifest, enabled, runtime_package, package_version, artifact_digest)
        values ('other', ${sql.json({ name: 'other' })}, true, true, '0.0.1', ${await artifactDigest(realpathSync(other))})`
      // The loader's own reason, not "does not ship it": the image holds two copies that disagree.
      await expect(startServer(0)).rejects.toThrow(/App other 0\.0\.1 can't be loaded from .*: Duplicate different artifacts for one app version/)
    } finally {
      vi.unstubAllEnvs()
      rmSync(conflicting, { recursive: true, force: true })
    }
  })
})

describe('serving the built web app', () => {
  function builtApp() {
    const dir = mkdtempSync(join(tmpdir(), 'fb-web-dist-'))
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>SPA</title>')
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log("app")')
    const target = new Hono<{ Variables: { user: never } }>()
    target.get('/api/ping', (c) => c.json({ message: 'pong' }))
    return { dir, target }
  }

  test('files are served as they are, a client route gets index.html, and server prefixes keep their own 404', async () => {
    const { dir, target } = builtApp()
    try {
      expect(serveWebDist(target as never, dir)).toBe(true)
      const asset = await target.request('/assets/app.js')
      await expectStatus(asset, 200)
      expect(await asset.text()).toBe('console.log("app")')
      for (const route of ['/', '/table/Person', '/featherbase/login']) {
        const page = await target.request(route)
        await expectStatus(page, 200)
        expect(await page.text()).toContain('<title>SPA</title>')
      }
      expect(await (await target.request('/api/ping')).json()).toEqual({ message: 'pong' })
      for (const owned of ['/api/nothing', '/files/x.txt', '/mcp', '/ws'])
        await expectStatus(await target.request(owned), 404)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  // #1786: a browser kept an earlier version's bar, whose other files were gone, and drew no sidebar.
  function release(dir: string, version: string) {
    rmSync(join(dir, 'assets'), { recursive: true, force: true })
    for (const folder of ['assets', 'featherbase']) mkdirSync(join(dir, folder), { recursive: true })
    writeFileSync(join(dir, 'index.html'), `<!doctype html><script type="module" src="/assets/main-${version}.js"></script>`)
    writeFileSync(join(dir, 'featherbase', 'bar.js'), `import "../assets/shared-${version}.js"`)
    writeFileSync(join(dir, 'assets', `shared-${version}.js`), version)
  }
  const barOf = (dir: string) => /src="([^"]+)"/.exec(composeRuntimeShell('<body></body>', { name: 'notes', title: 'Notes', bar: barAddress(dir) }))![1]!

  scenario("A browser kept the earlier version's files", async ({}, step) => {
    const { dir, target } = builtApp()
    try {
      const kept: Record<string, string> = {}
      let oldBar = ''
      await step("a person's browser kept the platform's page and bar from before an update", async () => {
        release(dir, 'before')
        serveWebDist(target as never, dir)
        oldBar = barOf(dir)
        for (const address of ['/', oldBar]) {
          const answer = await target.request(address)
          await expectStatus(answer, 200)
          expect(await answer.text()).toContain('before')
          expect(answer.headers.get('cache-control'), `${address} is checked each time`).toBe('no-cache')
          kept[address] = answer.headers.get('etag')!
        }
      })
      await step('the platform is updated and they open an app and the Admin again', async () => release(dir, 'after'))
      await step('both arrive in the new version', async () => {
        const admin = await target.request('/', { headers: { 'If-None-Match': kept['/']! } })
        await expectStatus(admin, 200)
        expect(await admin.text()).toContain('after')
        expect(barOf(dir), 'the app names the new bar, so a kept copy is not even looked at').not.toBe(oldBar)
        expect(await (await target.request(barOf(dir))).text()).toContain('after')
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('an unchanged page and bar are not sent again, a versioned file is kept for good, and a missing one is not found', async () => {
    const { dir, target } = builtApp()
    try {
      release(dir, 'now')
      serveWebDist(target as never, dir)
      for (const address of ['/', '/table/Person', barOf(dir)]) {
        const first = await target.request(address)
        const again = await target.request(address, { headers: { 'If-None-Match': first.headers.get('etag')! } })
        await expectStatus(again, 304)
        expect(await again.text()).toBe('')
        expect(again.headers.get('cache-control')).toBe('no-cache')
      }
      expect((await target.request('/assets/shared-now.js')).headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
      const gone = await target.request('/assets/shared-before.js')
      await expectStatus(gone, 404)
      expect(gone.headers.get('cache-control'), 'and that answer is not kept').toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('without a built web app the bar has its plain address', () => {
    expect(barAddress(join(tmpdir(), 'fb-web-dist-absent'))).toBe('/featherbase/bar.js')
  })

  test('without a built app nothing is mounted', async () => {
    const target = new Hono()
    expect(serveWebDist(target as never, join(tmpdir(), 'fb-web-dist-absent'))).toBe(false)
    expect(serveWebDist(target as never, '')).toBe(false)
    await expectStatus(await target.request('/'), 404)
  })
})
