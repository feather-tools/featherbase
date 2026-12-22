import type { TestClient } from 'feather-testing-postgres'

/** Explicit fixture setup: administrative privilege alone does not open an app
 * that only a role opens. Gives the client's person that role; call it after
 * installing the app that declares the role. */
export async function admit(client: TestClient, role: string): Promise<void> {
  if (!client.user) throw new Error(`Admitting to ${role} needs an identified client`)
  const { getDoc, saveDoc } = await import('../src/document')
  const person = await getDoc('Person', client.user, 'Administrator')
  const roles = person.roles as Record<string, unknown>[]
  if (!roles.some(row => row.role === role))
    await saveDoc('Person', { row_id: person.row_id, updated_at: person.updated_at, roles: [...roles, { role }] }, 'Administrator')
}
