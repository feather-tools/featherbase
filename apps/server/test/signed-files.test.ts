import { describe, expect } from 'vitest'
import { sql } from '../src/db'
import { deleteStored } from '../src/storage'
import { test } from './pg-test'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { expectStatus, grantRole } from './fixtures'

// FILE-003: private files are served only after a permission check on the
// document they are attached to. A signed URL, minted after that check,
// then serves without a session; tampered or expired signatures are rejected.
//
// Sandbox note: all rows roll back; the uploaded disk object is removed in
// each test's finally block.

const DT = 'Sec Doc Srv'
const READER_ROLE = 'Sec Reader'

async function setup(admin: TestClient, createUser: CreateUserFn) {
  await admin.post('/api/table_def', {
    name: DT,
    columns: [{ column_name: 'title', column_type: 'Data' }],
  })
  // A role that can read the table, and a document to attach the file to.
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: READER_ROLE } })
  await grantRole(admin, { table: DT, role: READER_ROLE, can_read: true })
  const docName = (
    await admin.post<{ row_id: string }>('/api/save_row', {
      table: DT,
      row: { title: 'secret' },
    })
  ).row_id

  // Two users: one holds the reader role, one holds nothing.
  const reader = await createUser({ roles: [READER_ROLE] })
  const outsider = await createUser({ roles: [] })

  // Admin uploads a private file attached to the document.
  const form = new FormData()
  form.append('file', new File(['classified'], 'sec.txt', { type: 'text/plain' }))
  form.append('is_private', '1')
  form.append('ref_table', DT)
  form.append('ref_name', docName)
  const up = await admin.fetch('/api/upload_file', { method: 'POST', body: form })
  const fileUrl = ((await up.json()) as { file_url: string }).file_url
  return { docName, reader, outsider, fileUrl }
}

describe('FILE-003: private files via signed URLs', () => {
  test('a user without read on the linked doc gets 403 for the private file', async ({
    admin,
    createUser,
    api,
  }) => {
    const { outsider, fileUrl } = await setup(admin, createUser)
    try {
      // #173: authenticated as the outsider (header credential), so a 403 here
      // is the permission check refusing — not a missing session.
      const res = await api.fetch(fileUrl, { headers: { cookie: `sid=${outsider.token}` } })
      await expectStatus(res, 403)
    } finally {
      await deleteStored(fileUrl).catch(() => {})
    }
  })

  test('that user also cannot mint a signed URL', async ({ admin, createUser }) => {
    const { outsider, fileUrl } = await setup(admin, createUser)
    try {
      await expect(
        outsider.get(`/api/signed_url?file_url=${encodeURIComponent(fileUrl)}`),
      ).rejects.toMatchObject({ status: 403 })
    } finally {
      await deleteStored(fileUrl).catch(() => {})
    }
  })

  test('a permitted (non-admin) user mints a signed URL that serves with no session', async ({
    admin,
    createUser,
    api,
  }) => {
    const { reader, fileUrl } = await setup(admin, createUser)
    try {
      const { signed_url } = await reader.get<{ signed_url: string }>(
        `/api/signed_url?file_url=${encodeURIComponent(fileUrl)}`,
      )
      expect(signed_url).toContain('signature=')

      // No Authorization header at all — the signature carries the grant.
      const served = await api.fetch(signed_url)
      await expectStatus(served, 200)
      expect(await served.text()).toBe('classified')
    } finally {
      await deleteStored(fileUrl).catch(() => {})
    }
  })

  test('rejects a tampered or expired signature (falls back to auth, which is absent)', async ({
    admin,
    createUser,
    api,
  }) => {
    const { reader, fileUrl } = await setup(admin, createUser)
    try {
      const { signed_url } = await reader.get<{ signed_url: string }>(
        `/api/signed_url?file_url=${encodeURIComponent(fileUrl)}`,
      )
      expect((await api.fetch(`${signed_url}0`)).status).toBe(401) // tampered sig
      const expired = signed_url.replace(/expires=\d+/, 'expires=1')
      expect((await api.fetch(expired)).status).toBe(401) // past expiry
    } finally {
      await deleteStored(fileUrl).catch(() => {})
    }
  })
})

describe('A private file’s link works for a short time', () => {
  test('a link handed out by a role still works after the role is taken away, and no new one is given', async ({ admin, createUser, api }) => {
    const { reader, fileUrl } = await setup(admin, createUser)
    try {
      const mint = () => reader.get<{ signed_url: string }>(`/api/signed_url?file_url=${encodeURIComponent(fileUrl)}`)
      const { signed_url } = await mint()
      await sql`delete from has_role where parent = ${reader.user!} and role = ${READER_ROLE}`
      await expectStatus(await api.fetch(signed_url), 200)
      await expect(mint()).rejects.toMatchObject({ status: 403 })
    } finally { await deleteStored(fileUrl).catch(() => {}) }
  })
})

// #1661: a share closes the record's files at once, so it never hands out a link that works by itself.
describe('A shared record’s files close with the share', () => {
  for (const on of ['the record', 'a comment on it'] as const)
    test(`a file on ${on}: the address in hand stops opening it`, async ({ admin, createUser, api }) => {
      const { docName, outsider, fileUrl } = await setup(admin, createUser)
      try {
        if (on === 'a comment on it') {
          await grantRole(admin, { table: 'Comment', role: 'All', can_read: true })
          const comment = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Comment', row: { ref_table: DT, ref_name: docName, content: 'see this' } })
          await sql`update file set ref_table = 'Comment', ref_name = ${comment.row_id} where file_url = ${fileUrl}`
        }
        const share = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Share', row: { share_table: DT, share_name: docName, person: outsider.user, read: true } })
        const { signed_url } = await outsider.get<{ signed_url: string }>(`/api/signed_url?file_url=${encodeURIComponent(fileUrl)}`)
        expect(signed_url).not.toContain('signature=')
        // It opens for them, signed in, and for nobody without a session.
        await expectStatus(await outsider.fetch(signed_url), 200)
        await expectStatus(await api.fetch(signed_url), 401)
        await admin.delete(`/api/table/Share/${share.row_id}`)
        await expectStatus(await outsider.fetch(signed_url), 403)
      } finally { await deleteStored(fileUrl).catch(() => {}) }
    })
})
