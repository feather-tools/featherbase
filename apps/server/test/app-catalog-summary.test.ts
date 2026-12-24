// #1236: an app says what it is for, in one line, and names its icon, in its
// manifest; the app catalog hands both to the app switcher, with the app's
// accent. Anything else is refused when the app is found.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, expect } from 'vitest'
import { discoverPackages } from '../src/runtime-packages'
import { test } from './pg-test'

const REPAIRS_FOLDER = resolve('../..', 'test-apps/repairs')
const OTHER = resolve('../..', 'test-apps/other')

/** Repairs, copied, with its manifest changed by `change`; what finding it says. */
async function findChanged(change: (manifest: Record<string, unknown>) => Record<string, unknown>) {
  const copy = await mkdtemp(resolve('test/.catalog-summary-'))
  try {
    await cp(REPAIRS_FOLDER, copy, { recursive: true, filter: (source) => !source.includes('node_modules') })
    const manifest = JSON.parse(await readFile(resolve(copy, 'featherbase.json'), 'utf8'))
    await writeFile(resolve(copy, 'featherbase.json'), JSON.stringify(change(manifest)))
    return JSON.stringify(await discoverPackages([copy]))
  } finally {
    await rm(copy, { recursive: true, force: true })
    await discoverPackages([])
  }
}

describe('#1236: what an app is for, in the app catalog', () => {
  test('the catalog gives each app its one line, its icon and its accent', async ({ admin }) => {
    expect(await discoverPackages([REPAIRS_FOLDER])).toEqual([])
    await admin.post('/api/install_app', { name: 'repairs' })
    const catalog = await admin.get<{ name: string; summary?: string; icon?: string; accent?: string }[]>('/api/app_catalog')
    expect(catalog.find((app) => app.name === 'repairs')).toMatchObject({
      summary: 'Report something broken, and follow it until it is fixed', icon: 'checklist', accent: 'green',
    })
    await discoverPackages([])
  })

  test('an icon outside the set is refused when the app is found', async () => {
    expect(await findChanged((manifest) => ({ ...manifest, icon: 'rocket' }))).toMatch(/icon/)
  })

  test('a summary longer than one line is refused when the app is found', async () => {
    expect(await findChanged((manifest) => ({ ...manifest, summary: 'x'.repeat(81) }))).toMatch(/summary/)
  })

  test('an app may say neither', async () => {
    expect(await findChanged(({ summary: _s, icon: _i, ...manifest }) => manifest)).toBe('[]')
  })
})

describe("#1237: an app's own page for one of its rows", () => {
  test('the catalog gives it, for the record page to open', async ({ admin }) => {
    const copy = await mkdtemp(resolve('test/.catalog-record-pages-'))
    try {
      await cp(REPAIRS_FOLDER, copy, { recursive: true, filter: (source) => !source.includes('node_modules') })
      const manifest = JSON.parse(await readFile(resolve(copy, 'featherbase.json'), 'utf8'))
      await writeFile(resolve(copy, 'featherbase.json'), JSON.stringify({ ...manifest, recordPages: { 'repairs.request': '/repairs/?request={row}' } }))
      expect(await discoverPackages([copy])).toEqual([])
      await admin.post('/api/install_app', { name: 'repairs' })
      const catalog = await admin.get<{ name: string; recordPages?: Record<string, string> }[]>('/api/app_catalog')
      expect(catalog.find((app) => app.name === 'repairs')?.recordPages).toEqual({ 'repairs.request': '/repairs/?request={row}' })
    } finally {
      await rm(copy, { recursive: true, force: true })
      await discoverPackages([])
    }
  })

  // ADR 0030: a package may open a row of any Table, on any page of this site. Opening the row is the reader's permissions' call.
  test("a page for a Table that is not the app's own is accepted", async () => {
    expect(await findChanged((manifest) => ({ ...manifest, recordPages: { Person: '/repairs/?person={row}' } }))).toBe('[]')
  })

  test("a page at another package's address is accepted", async () => {
    expect(await findChanged((manifest) => ({ ...manifest, recordPages: { 'repairs.repair': '/dash/?repair={row}' } }))).toBe('[]')
  })

  test('a page on another site is refused', async () => {
    expect(await findChanged((manifest) => ({ ...manifest, recordPages: { 'repairs.repair': '//evil.example/{row}' } }))).toMatch(/not a page of this site/)
  })

  test('a page with no place for the row is refused', async () => {
    expect(await findChanged((manifest) => ({ ...manifest, recordPages: { 'repairs.repair': '/repairs/' } }))).toMatch(/\{row\}/)
  })
})

/** A made-up app whose entry Table only its own role, Other Member, reads: found, then forgotten. */
async function withMemberOnly(run: () => Promise<void>) {
  const copy = await mkdtemp(resolve('test/.catalog-member-only-'))
  try {
    await cp(OTHER, copy, { recursive: true })
    const manifest = JSON.parse(await readFile(resolve(copy, 'featherbase.json'), 'utf8'))
    await writeFile(resolve(copy, 'featherbase.json'), JSON.stringify({
      ...manifest, roles: ['Other Member'], permissions: [{ table: 'other.task', role: 'Other Member', can_read: true, can_write: true }],
    }))
    expect(await discoverPackages([copy])).toEqual([])
    await run()
  } finally {
    await rm(copy, { recursive: true, force: true })
    await discoverPackages([])
  }
}

describe('#1236 (option A): who an installed app opens for, on the Apps page', () => {
  test("an installed app's entry names the roles that open it; an app not installed names none", async ({ admin }) => {
    await withMemberOnly(async () => {
      await admin.post('/api/install_app', { name: 'other' })
      const { catalog } = await admin.get<{ catalog: { name: string; installed: boolean; opensFor?: unknown }[] }>('/api/apps')
      expect(catalog.find((app) => app.name === 'other')).toMatchObject({ installed: true, opensFor: { everyone: false, roles: ['Other Member'], gated: false } })
      for (const app of catalog.filter((entry) => !entry.installed)) expect(app.opensFor).toBeUndefined()
    })
  })
})

describe('#1236, Codex review round 11: no mandatory policy is no ceiling, not no access', () => {
  test('an app whose entry Table every role reads opens for everyone', async ({ admin }) => {
    expect(await discoverPackages([REPAIRS_FOLDER])).toEqual([])
    await admin.post('/api/install_app', { name: 'repairs' })
    const { catalog } = await admin.get<{ catalog: { name: string; opensFor?: unknown }[] }>('/api/apps')
    expect(catalog.find((app) => app.name === 'repairs')?.opensFor).toMatchObject({ everyone: true, roles: [], gated: false })
    await discoverPackages([])
  })
})

describe('#1236, Codex review round 12: a grant and a mandatory policy are separate requirements', () => {
  test('the summary keeps the roles granted read apart from the roles the policy admits', async ({ admin }) => {
    await withMemberOnly(async () => {
      await admin.post('/api/install_app', { name: 'other' })
      const { catalog } = await admin.get<{ catalog: { name: string; opensFor?: { roles: string[]; admits?: string[] } }[] }>('/api/apps')
      const opensFor = catalog.find((app) => app.name === 'other')?.opensFor
      // Never an intersection: the granted roles are listed whatever the policy admits.
      expect(opensFor?.roles).toEqual(['Other Member'])
      if (opensFor?.admits) expect(Array.isArray(opensFor.admits)).toBe(true)
    })
  })
})

describe("#1385: an app's own sidebar sections, declared in its manifest", () => {
  const sidebar = (items: unknown[]) => ({ version: 1, sections: [{ id: 'pages', title: 'Pages', items }] })

  test('the catalog gives them, each address resolved under the app', async ({ admin }) => {
    const copy = await mkdtemp(resolve('test/.catalog-sidebar-'))
    try {
      await cp(REPAIRS_FOLDER, copy, { recursive: true, filter: (source) => !source.includes('node_modules') })
      const manifest = JSON.parse(await readFile(resolve(copy, 'featherbase.json'), 'utf8'))
      await writeFile(resolve(copy, 'featherbase.json'), JSON.stringify({
        ...manifest,
        sidebar: sidebar([
          { label: 'Inbox', address: '#page=inbox', icon: 'inbox', count: 3 },
          { label: 'Projects', address: '?view=projects', icon: 'folder', children: [{ label: 'Launch', address: '?view=projects&project=a' }] },
          { label: 'All Repairs In Featherbase', address: '/featherbase/admin/table/repairs.repair', icon: 'table' },
        ]),
      }))
      expect(await discoverPackages([copy])).toEqual([])
      await admin.post('/api/install_app', { name: 'repairs' })
      const catalog = await admin.get<{ name: string; sidebar?: { items: { address: string; children?: { address: string }[] }[] }[] }[]>('/api/app_catalog')
      const items = catalog.find((app) => app.name === 'repairs')?.sidebar?.[0].items
      expect(items?.map((item) => item.address)).toEqual(['/repairs/#page=inbox', '/repairs/?view=projects', '/featherbase/admin/table/repairs.repair'])
      expect(items?.[1].children?.[0].address).toBe('/repairs/?view=projects&project=a')
      // Slice 5: the command bar finds each declared row, its nested rows too, as a page of the app.
      const { pages } = await admin.get<{ pages: { label: string; href: string; kind: string }[] }>('/api/command_destinations')
      expect(pages.filter((page) => page.kind === 'App page')).toEqual([
        { label: 'Repairs — Inbox', href: '/repairs/#page=inbox', kind: 'App page' },
        { label: 'Repairs — Projects', href: '/repairs/?view=projects', kind: 'App page' },
        { label: 'Repairs — Launch', href: '/repairs/?view=projects&project=a', kind: 'App page' },
      ])
    } finally {
      await rm(copy, { recursive: true, force: true })
      await discoverPackages([])
    }
  })

  test("a row named after one of the platform's own pieces is refused", async () => {
    expect(await findChanged((manifest) => ({ ...manifest, sidebar: sidebar([{ label: 'Recently Opened', address: '#recent', icon: 'list' }]) }))).toMatch(/platform/)
  })

  test("an address on another site, or a script, is refused", async () => {
    expect(await findChanged((manifest) => ({ ...manifest, sidebar: sidebar([{ label: 'Elsewhere', address: '//example.com/', icon: 'link' }]) }))).toMatch(/address/)
    expect(await findChanged((manifest) => ({ ...manifest, sidebar: sidebar([{ label: 'Run', address: 'javascript:alert(1)', icon: 'link' }]) }))).toMatch(/address/)
  })

  test('an icon outside the set is refused', async () => {
    expect(await findChanged((manifest) => ({ ...manifest, sidebar: sidebar([{ label: 'Inbox', address: '#inbox', icon: 'rocket' }]) }))).toMatch(/icon/)
  })
})
