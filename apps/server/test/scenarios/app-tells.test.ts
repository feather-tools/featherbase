// notifications-email-and-webhooks: an app's action tells a person (#1669), proved through the made-up app Shifts.
import { afterEach, describe, expect, vi } from 'vitest'
import { approve, listed, notices, shiftsWorld } from '../bell-world'
import { expectRefused } from '../fixtures'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { sql } from '../../src/db'

const scenario = scenarioFor(test, 'notifications-email-and-webhooks')
afterEach(() => vi.unstubAllEnvs())
const emails = async () => (await sql`select recipient, subject, body from email_queue order by created_at`) as unknown as { recipient: string; subject: string; body: string }[]
type World = Awaited<ReturnType<typeof shiftsWorld>>

describe('notifications-email-and-webhooks', () => {
  scenario("Asha approves Ravi's swap", async ({ admin, createUser }, step) => {
    let w!: World, answers!: unknown[]
    await step('Asha uses the app Shifts, on a site with no mail server', async () => { vi.stubEnv('SMTP_HOST', ''); w = await shiftsWorld(admin, createUser) })
    await step("Asha approves Ravi's swap, and her browser sends that twice", async () => {
      const key = crypto.randomUUID()
      answers = [await approve(w.asha, { swap: w.swap }, key), await approve(w.asha, { swap: w.swap }, key)]
    })
    await step('Ravi has one notice from Asha, and Shifts learned that no email reached him', async () => {
      expect(await listed(w.ravi)).toEqual(['Asha Rao: Approved your swap | See you on Friday. | [Friday, 10 am to 12 noon]'])
      expect(answers).toEqual([{ result: { told: { emailed: false } } }, { result: { told: { emailed: false } } }])
      expect(await emails()).toHaveLength(1)
    })
  })

  scenario('The approval is not saved', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha uses the app Shifts', async () => { w = await shiftsWorld(admin, createUser) })
    await step("Asha approves Ravi's swap and Shifts refuses it at the last moment", () =>
      expectRefused(approve(w.asha, { swap: w.swap, fail: true }), 417, 'The rota is locked'))
    await step('Ravi has no notice and no email', async () => {
      expect(await notices(w.ravi)).toEqual([])
      expect(await emails()).toEqual([])
    })
  })
})

describe('what the app is told', () => {
  test('whether the email can reach the person; nothing said of someone there is nobody to tell', async ({ admin, createUser }) => {
    vi.stubEnv('SMTP_HOST', 'mail.example.test')
    const w = await shiftsWorld(admin, createUser)
    const told = async (payload: Record<string, unknown>) => (await approve(w.asha, { swap: w.swap, ...payload })).result.told
    expect(await told({})).toEqual({ emailed: true })
    expect(await told({ email: false })).toEqual({ emailed: false })
    await sql`update person set email = null where row_id = ${w.ravi.user!}`
    expect(await told({})).toEqual({ emailed: false })
    await sql`update person set enabled = false where row_id = ${w.ravi.user!}`
    expect(await told({})).toBe(false)
    expect(await told({ tell: 'nobody@example.test' })).toBe(false)
    expect(await emails()).toHaveLength(1)
  })

  test('its email links to the page the notice opens, and a wrong path or half a link is refused', async ({ admin, createUser }) => {
    const w = await shiftsWorld(admin, createUser)
    await approve(w.asha, { swap: w.swap, notice: { path: '?view=swaps' } })
    expect((await emails())[0]!.body).toMatch(/^See you on Friday\.\n\nOpen it here: .+\/shifts\/\?view=swaps$/)
    expect((await notices(w.ravi))[0]!.link).toEqual({ page: { label: 'Swaps', href: '/shifts/?view=swaps' } })
    for (const notice of [{ path: 'https://elsewhere.test' }, { path: 'swaps' }, { reference_name: undefined }])
      await expectRefused(approve(w.asha, { swap: w.swap, notice }), 417)
    expect(await notices(w.ravi)).toHaveLength(1)
  })
})
