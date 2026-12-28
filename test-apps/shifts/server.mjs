// #1669: a made-up app that tells people things, from what someone does in it and from its daily job.
export const platformVersion = '2026-10'

export const actions = {
  /** Approves a swap and tells whoever asked for it. `fail`: refuses at the last moment, after telling them. */
  async approve({ payload, documents, people, reject }) {
    const swap = await documents.get('shifts.swap', payload.swap)
    await documents.update('shifts.swap', { row_id: swap.row_id, updated_at: swap.updated_at, state: 'Approved' })
    const told = await people.notify(payload.tell ?? swap.created_by, {
      subject: 'Approved your swap', body: 'See you on Friday.', email: payload.email !== false,
      ref_table: 'shifts.swap', reference_name: swap.row_id, ...payload.notice,
    })
    if (payload.fail) reject('The rota is locked')
    return { told }
  },
}

export const jobs = {
  async nudge({ people }) {
    for (const { person } of await people.list())
      await people.notify(person, { subject: 'Nothing running since 9:00 am', body: 'Start something, or log the time.', path: '?day=today' })
  },
}
