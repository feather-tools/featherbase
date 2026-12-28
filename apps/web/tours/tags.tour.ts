// Tagging, on an ordinary day (#1656). Meena plans visits and works on the Visits app's own page. She adds, sees, picks and
// removes tags, on more than one visit, puts back one she took off by mistake, and comes back; Arun, who may only read
// visits, sees who took a tag off. Meanwhile the administrator renames one for everybody, and she
// finds her visits by it (#1867). What she may not do, and what goes
// wrong, is tested where it is decided: the server's rules in apps/server/test/tags.test.ts, the screen's in
// apps/web/test/tags.test.tsx and tag-filter.test.tsx.
import type { Session } from 'feather-testing-core/playwright'
import { ADMIN, ensureApp, ensurePerson, tour, type Person } from './tour'

const MEENA: Person = { user: 'meena@visits.example', password: 'tour-meena-pw', fullName: 'Meena Iyer' }
const ARUN: Person = { user: 'arun@visits.example', password: 'tour-arun-pw', fullName: 'Arun Prakash' }
const GATE = '/visits/#VIS-1', LIFT = '/visits/#VIS-2', FENCE = '/visits/#VIS-3'

/** The list holds these visits and no others. */
const lists = (page: Session, ...visits: string[]) => {
  page.assertHas('[data-testid="list-rows"] tr', { count: visits.length })
  for (const visit of visits) page.assertHas('[data-testid="list-rows"] tr', { text: visit })
  return page
}
const GATE_IN_THE_ADMIN = '/featherbase/admin/table/visits.visit/row/VIS-1'

const addTag = (visit: Session, tag: string) => visit.fillIn('Find or add a tag', tag).pressKey('Enter')
/** The visit has these tags and no others. */
const hasTags = (visit: Session, ...tags: string[]) =>
  visit.within('[data-testid="tag-list"]', (line) => {
    line.assertHas('[data-testid="tag-chip"]', { count: tags.length })
    for (const tag of tags) line.assertHas('[data-testid="tag-chip"]', { text: tag, exact: true })
    return line
  })

tour('Meena tags her visits as she goes through them', async ({ story, request }) => {
  await ensureApp(request, 'visits', {
    'visits.visit': [
      { row_id: 'VIS-1', title: 'Check the gate' },
      { row_id: 'VIS-2', title: 'Repair the lift' },
      { row_id: 'VIS-3', title: 'Paint the fence' },
    ],
  })
  await ensurePerson(request, { ...MEENA, roles: ['Visit Planner'] })
  await ensurePerson(request, { ...ARUN, roles: [] })
  const s = await story(MEENA)

  await s.chapter('She tags her visits', 15_000, async () => {
    await s.step('The gate is a customer visit, and urgent', async () => {
      const visit = s.session.visit(GATE).assertText('Check the gate').clickButton('Tag')
      addTag(addTag(visit, 'customer visit'), 'urgent')
      await hasTags(visit, 'customer visit', 'urgent')
    })
    await s.step('On the lift both tags are offered, and she picks "urgent"', async () => {
      const visit = s.session.visit(LIFT).assertText('Repair the lift').clickButton('Tag')
      await visit
        .assertHas('[role="option"]', { count: 2 })
        .assertHas('[role="option"]', { text: 'customer visit' })
        .within('[role="listbox"]', (offered) => offered.click('urgent'))
      await hasTags(visit, 'urgent')
    })
    await s.step('The fence needs a new one, "waiting for parts"', async () => {
      const visit = s.session.visit(FENCE).assertText('Paint the fence').clickButton('Tag')
      await hasTags(addTag(visit, 'waiting for parts'), 'waiting for parts')
    })
  })

  await s.chapter('She takes one off by mistake', 15_000, async () => {
    await s.step('"Customer visit" goes from the gate, and Undo puts it back', async () => {
      const visit = s.session.visit(GATE).assertText('Check the gate')
      await hasTags(visit.clickButton('Remove customer visit').assertText('Removed “customer visit”'), 'urgent')
      await hasTags(visit.clickButton('Undo removing customer visit').refuteText('Removed “customer visit”'), 'customer visit', 'urgent')
      // The history on her own page follows what she does.
      await visit.assertText('removed the tag customer visit')
    })
  })

  await s.chapter('She comes back later', 15_000, async () => {
    await s.step('The gate still has both, and is no longer urgent', async () => {
      const visit = s.session.visit(GATE).assertText('Check the gate')
      await hasTags(visit, 'customer visit', 'urgent')
      await hasTags(visit.clickButton('Remove urgent'), 'customer visit')
    })
    await s.step('It stays that way, and the lift is still urgent', async () => {
      await hasTags(s.session.reload().assertText('Check the gate'), 'customer visit')
      await hasTags(s.session.visit(LIFT).assertText('Repair the lift'), 'urgent')
    })
  })

  await s.chapter('Arun wonders where "urgent" went', 15_000, async () => {
    await s.step('The history of the gate tells him, on the app\'s page', async () => {
      s.show(await s.as(ARUN))
      await s.session.visit(GATE).assertText('Check the gate').assertText('Meena Iyer removed the tag urgent')
    })
    await s.step('And so does the Admin, for Meena, who may work there', async () => {
      s.show(s.lead)
      await s.session.visit(GATE_IN_THE_ADMIN).click('Activity').assertText('Meena Iyer removed the tag urgent')
    })
  })

  await s.chapter('The administrator says what "urgent" means', 20_000, async () => {
    // Left open: she does not reload it.
    await hasTags(s.session.visit(LIFT).assertText('Repair the lift'), 'urgent')
    await s.step('On the Tags page, it becomes "very urgent"', async () => {
      await s.as({ ...ADMIN, fullName: 'Administrator' })
      await s.session.visit('/featherbase/admin/table/tag').click('urgent')
        .fillIn('Tag', 'very urgent').fillIn('When To Use It', 'Must be done today').clickButton('Save').assertText('Saved')
    })
    await s.step('The lift, still open on her screen, changes by itself; and she reads what it means when she tags the gate', async () => {
      s.show(s.lead)
      await hasTags(s.session.assertText('Repair the lift'), 'very urgent')
      const visit = s.session.visit(GATE).assertText('Check the gate').clickButton('Tag').assertText('Must be done today')
      await visit.within('[role="listbox"]', (offered) => offered.click('very urgent'))
      await hasTags(visit, 'customer visit', 'very urgent')
    })
  })

  await s.chapter('She finds her visits by their tags', 15_000, async () => {
    await s.step('Of all her visits, two are very urgent', async () => {
      const list = s.session.visit('/visits/').assertText('Paint the fence').clickButton('Tags')
      await lists(list.within('[role="listbox"]', (offered) => offered.click('very urgent')), 'Check the gate', 'Repair the lift')
    })
    await s.step('One of them is a customer visit too, and she opens it', async () => {
      const list = s.session.within('[role="listbox"]', (offered) => offered.click('customer visit'))
      await hasTags(lists(list, 'Check the gate').pressKey('Escape').clickLink('Check the gate'), 'customer visit', 'very urgent')
    })
    await s.step('Back on the list, she takes "customer visit" off, and the lift is there again', async () => {
      await s.page.goBack()
      const list = s.session
      await lists(lists(list, 'Check the gate').clickButton('Remove Tag customer visit filter'), 'Check the gate', 'Repair the lift')
    })
  })
})
