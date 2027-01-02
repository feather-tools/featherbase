// #2023 fixture: an app whose scope provider lists several Tables, and whose reads are scoped by the places it gives:
// `rounds` reads inside its transaction, `sent` is outbound and reads in its prepare step. Every row is made up.
export const platformVersion = '2026-10'
export const calls = { provider: 0, handler: 0 }
const mine = (person, fields) => ({ filters: [['person', '=', person.id]], fields, order_by: `${fields.at(-1)} asc`, limit_page_length: 500 })
const BY_ROLE = { 'Round Auditor': 'A1', 'Round Inspector': 'I1' }
export const scopeProviders = {
  // A store someone is posted at, a section of one, and a store they cover for somebody else: three Tables.
  async posts({ person, documents }) {
    calls.provider++
    const stores = await documents.list('postrounds.store_post', mine(person, ['store']))
    const sections = await documents.list('postrounds.section_post', mine(person, ['store', 'section']))
    const covers = await documents.list('postrounds.cover', mine(person, ['store']))
    return [
      ...stores.map(row => ({ label: `Store ${row.store}`, filters: { store: [row.store] } })),
      ...sections.map(row => ({ label: `${row.store} / ${row.section}`, filters: { store: [row.store], section: [row.section] } })),
      ...covers.map(row => ({ label: `Cover ${row.store}`, filters: { store: [row.store] } })),
      // A role may give a place too, with no row behind it.
      ...Object.entries(BY_ROLE).filter(([role]) => person.roles.includes(role)).map(([role, store]) => ({ label: role, filters: { store: [store] } })),
    ]
  },
}
const bodies = async (documents, table) => (await documents.list(table, { fields: ['body'], order_by: 'body asc', limit_page_length: 500 })).map(row => row.body)
export const reads = {
  async rounds({ authorization, documents }) {
    calls.handler++
    return { places: authorization.places.map(place => place.label), rounds: await bodies(documents, 'postrounds.round') }
  },
  sent: Object.assign(function sent({ prepared }) {
    calls.handler++
    return prepared
  }, {
    async prepare({ documents }) {
      return { rounds: await bodies(documents, 'postrounds.round'), stops: await bodies(documents, 'postrounds.stop'),
        count: await documents.count('postrounds.stop') }
    },
  }),
}
