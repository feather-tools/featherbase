// #1765: made-up packaged apps for the tests of removing one, and the calls they make.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterAll, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { discoverPackages } from '../src/runtime-packages'
import { forgetRuntimePackages } from '../src/apps'

const dirs: string[] = []
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }) })

type Extra = Record<string, unknown>

export const text = (column_name: string) => ({ column_name, label: column_name, column_type: 'Data' })
export const link = (column_name: string, reference_table: string) => ({ column_name, label: column_name, column_type: 'Reference', reference_table })

/** One Table of a made-up app, numbered 1, 2, 3 as a new Table is. */
export const table = (name: string, columns: unknown[] = [text('title')], extra: Extra = {}) => ({ name, label: name.split('.').at(-1), module: 'Storeroom', columns, ...extra })

export async function appFolder(name: string, tables: { name: string }[], extra: Extra = {}, files: Record<string, string> = {}): Promise<string> {
  const directory = await mkdtemp(resolve('test/.removal-'))
  dirs.push(directory)
  await writeFile(resolve(directory, 'package.json'), JSON.stringify({ name: `@removal-proof/${name}`, type: 'module', files: ['featherbase.json', ...Object.keys(files)] }))
  await writeFile(resolve(directory, 'featherbase.json'), JSON.stringify({
    manifestVersion: 1, platformVersion: '2026-10', name, version: '0.1.0', title: name, entryTable: tables[0].name, tables, permissions: [], ...extra,
  }))
  for (const [file, body] of Object.entries(files)) await writeFile(resolve(directory, file), body)
  return directory
}

export async function install(admin: TestClient, folders: string[], ...names: string[]) {
  expect(await discoverPackages(folders)).toEqual([])
  for (const name of names) await admin.post('/api/install_app', { name })
}

export const switchOff = (admin: TestClient, name: string) => admin.post('/api/set_app_enabled', { name, enabled: false })

/** The server starts again without these apps' files. */
export async function codeGone(...left: string[]) {
  forgetRuntimePackages()
  await discoverPackages(left)
}

/** Words, with each record that stays named as one. */
export type Words = (string | { record: { table: string; row: string; name: string; canOpen: boolean } })[]
export interface Preview {
  name: string; title: string; version: string; planId: string; blockers: Words[]
  tables: { table: string; label: string; rows: number }[]
  goes: { what: string; count: number }[]
  roles: { role: string; people: number }[]
  jobs: string[]
  changes: { table: string; column: string; rows: number; becomes: string }[]
  stays: { what: string; why: string }[]
}

/** What stands in the way as one line of text. */
export const said = (words: Words) => words.map((part) => typeof part === 'string' ? part : part.record.name).join('')
export const preview = (admin: TestClient, name: string) => admin.post<Preview>('/api/preview_app_removal', { name })
export const counts = (p: Preview) => Object.fromEntries(p.goes.map((g) => [g.what, g.count]))

/** Preview, then confirm that preview by typing the name. */
export async function remove(admin: TestClient, name: string) {
  const { planId } = await preview(admin, name)
  return admin.post<{ name: string; tables: { table: string; rows: number }[] }>('/api/remove_app', { name, planId, confirm: name })
}

export async function save(admin: TestClient, table: string, row: Extra) {
  const app = table.split('.')[0]
  const res = await admin.fetch('/api/save_row', { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(table.includes('.') ? { 'X-Featherbase-App-Version': `${app}@0.1.0` } : {}) },
    body: JSON.stringify({ table, row }) })
  expect([res.status, res.status < 300 ? '' : await res.text()]).toEqual([res.status < 300 ? res.status : 201, ''])
  return await res.json() as { row_id: string; updated_at: string } & Extra
}
