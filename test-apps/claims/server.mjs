// A made-up app for #1772: expense claims with three levels and four actions.
// Who may use an action is the platform's: the app's manifest says which level has it, and the site can change that.
// What stays here is the app's own rule about the record: the step a claim is at, and "nobody decides their own claim".
export const platformVersion = '2026-10'

// The manifest's `when` says at which step each button shows; the step it leads to is here.
const STEPS = {
  submit: { from: ['Draft', 'Sent Back'], to: 'Submitted' },
  approve: { from: ['Submitted'], to: 'Approved', decides: true },
  send_back: { from: ['Submitted'], to: 'Sent Back', decides: true },
  pay: { from: ['Approved'], to: 'Paid' },
}

function step(name) {
  return async ({ payload, documents, user, userName, reject }) => {
    if (!payload || typeof payload.row !== 'string') reject('Expected the claim', { row: 'Required' })
    const claim = await documents.get('claims.claim', payload.row)
    const rule = STEPS[name]
    if (!rule.from.includes(claim.status)) reject(`A claim that is ${claim.status} can't take this step`)
    if (rule.decides && claim.created_by === user) reject("Nobody decides their own claim")
    const saved = await documents.update('claims.claim', {
      row_id: claim.row_id, updated_at: claim.updated_at, status: rule.to, ...(rule.decides ? { decided_by: userName } : {}),
    })
    return { claim: saved.row_id, status: rule.to }
  }
}

export const actions = { submit: step('submit'), approve: step('approve'), send_back: step('send_back'), pay: step('pay') }

