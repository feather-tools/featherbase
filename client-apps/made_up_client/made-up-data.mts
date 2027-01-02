// Made-up tickets for the site made_up_client/tickets-only (`pnpm dev made_up_client/tickets-only --made-up-data`,
// and every `pnpm prototype`). They are raised through Tickets' own actions, as a person would, so its rules hold.
// Run again, it adds nothing: each request carries the same key as the first time. Every name is made up.
const api = process.env.FEATHERBASE_API_URL ?? 'http://127.0.0.1:8000'
const { version } = (await import('../../example-apps/tickets/featherbase.json', { with: { type: 'json' } })).default

const signIn = await fetch(`${api}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usr: 'Administrator', pwd: 'admin' }) })
if (!signIn.ok) throw new Error(`Signing in as Administrator failed (HTTP ${signIn.status})`)
const { token } = (await signIn.json()) as { token: string }

interface Ticket { row_id: string; updated_at: string; ticket_state: string }
async function act(action: string, key: string, payload: Record<string, unknown>): Promise<Ticket> {
  const answer = await fetch(`${api}/api/app_actions/tickets/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'X-Featherbase-App-Version': `tickets@${version}` },
    body: JSON.stringify({ idempotencyKey: key, payload }),
  })
  const body = (await answer.json().catch(() => null)) as { result?: { ticket: Ticket }; error?: { message: string } } | null
  if (!answer.ok || !body?.result) throw new Error(`Tickets ${action} failed: ${body?.error?.message ?? `HTTP ${answer.status}`}`)
  return body.result.ticket
}

// What was asked, and how far it has come: new, started, or done.
const TICKETS: [title: string, original: string, reached: 'new' | 'started' | 'done'][] = [
  ['Printer on the second floor is not working', 'It shows a paper jam but there is none.', 'started'],
  ['New joiner needs a laptop by Monday', 'Kavya Iyer joins the buying team on Monday.', 'new'],
  ['Sales report shows last month twice', 'The December column repeats on the store summary.', 'started'],
  ['Door badge stopped working at Lakeside', 'Arun Prakash cannot open the stock room.', 'done'],
  ['Please add Hill Road to the weekly stock mail', 'The store opened last week.', 'new'],
  ['Billing counter 3 screen flickers', 'It started after the power cut.', 'new'],
  ['Shelf labels for the new saree section', 'Forty labels, the same size as the old ones.', 'done'],
  ['Wi-Fi drops in the Riverside back office', 'Every afternoon, for a few minutes.', 'new'],
]

let made = 0
for (const [index, [title, original, reached]] of TICKETS.entries()) {
  const key = `made-up-ticket-${index + 1}`
  let ticket = await act('create', key, { kind: 'generic', title, original, details: {} })
  if (reached !== 'new' && ticket.ticket_state === 'New') ticket = await act('start', `${key}-start`, { row_id: ticket.row_id, updated_at: ticket.updated_at })
  if (reached === 'done' && ticket.ticket_state !== 'Resolved') await act('resolve', `${key}-resolve`, { row_id: ticket.row_id, updated_at: ticket.updated_at, reason: 'Fixed on site.', reference: 'Checked with the person who asked.' })
  made++
}
console.log(`Made-up tickets: ${made}, raised by Administrator. Nothing here is real.`)
console.log('Sign in as Administrator / admin (development only).')
