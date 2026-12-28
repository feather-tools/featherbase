// #1670: an app's page placing the platform's record and person picker, and the field for any other column. No build: React and the kit come from the
// platform's import map, and the kit's page client signs in by the cookie. The visit is named in the address
// (`#VIS-1`); the page reads it, lets the person pick its site and lead, and saves with their own rights.
// #1656: the visit's tags, and its history with who changed them, the same as in the Admin: naming the visit is enough.
// #1867: with nothing named, the list of visits: naming the Table is enough, and its tags and Tags button come with it.
// #1676: `#site/BAY` and `#person/psn_…` show what is linked to a site or a person: naming the record is enough.
import { createElement as h, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ColumnField, Comments, LinkedRecords, PersonPicker, RecordPagesProvider, RecordPicker, TableList, Tags, Writes, usePlatform, usePlatformChange, usePlatformRead } from '@featherbase/ui-kit'

const VISITS = '/api/table/visits.visit'
// The visit's other columns, each drawn as the Admin's form draws it: naming the column is enough.
const OTHERS = ['visit_date', 'kind', 'done', 'notes', 'photo']

function Visit({ id }) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const at = `${VISITS}/${encodeURIComponent(id)}`
  const visit = usePlatformRead(at)
  const [site, setSite] = useState(null)
  const [lead, setLead] = useState(null)
  const [others, setOthers] = useState({})
  const [wrong, setWrong] = useState({})
  const [said, setSaid] = useState('')
  useEffect(() => {
    if (!visit.data) return
    setSite(visit.data.site ?? null)
    setLead(visit.data.lead ?? null)
    setOthers(Object.fromEntries(OTHERS.map((column) => [column, visit.data[column] ?? null])))
  }, [visit.data])
  if (visit.error) return h('p', { role: 'alert' }, 'This visit could not be read.')
  if (!visit.data) return h('p', null, 'Loading…')
  async function save() {
    setSaid('')
    setWrong({})
    try {
      await calls.patch(at, { site, lead, ...others, updated_at: visit.data.updated_at })
      await changed(at)
      setSaid('Saved')
    } catch (err) {
      // The platform names the fields at fault (#1671): each one says so beside its box.
      setWrong(err.fields ?? {})
      setSaid(err.status ? err.message : 'Save failed')
    }
  }
  return h('section', { 'data-testid': 'visit-form', style: { display: 'grid', gap: '0.75rem', maxWidth: '32rem' } },
    h('a', { href: '#' }, 'All Visits'),
    h('h2', null, visit.data.title),
    h(Tags, { table: 'visits.visit', row: id }),
    h('label', null, 'Site', h(RecordPicker, { table: 'visits.site', name: 'site', label: 'Site', value: site, onChange: setSite })),
    h('label', null, 'Lead', h(PersonPicker, { name: 'lead', label: 'Lead', value: lead, onChange: setLead })),
    ...OTHERS.map((column) => h(ColumnField, {
      key: column, table: 'visits.visit', column, row: id, value: others[column] ?? null, error: wrong[column],
      onChange: (value) => setOthers((now) => ({ ...now, [column]: value })),
    })),
    h(Writes, null, h('button', { type: 'button', onClick: save, 'data-testid': 'visit-save' }, 'Save')),
    said && h('p', { role: 'status', 'data-testid': 'visit-said' }, said),
    h(Comments, { table: 'visits.visit', row: id, changedAt: visit.data.updated_at }),
  )
}

function Page() {
  const [id, setId] = useState(decodeURIComponent(location.hash.slice(1)))
  useEffect(() => {
    const moved = () => setId(decodeURIComponent(location.hash.slice(1)))
    addEventListener('hashchange', moved)
    return () => removeEventListener('hashchange', moved)
  }, [])
  if (!id) return h(RecordPagesProvider, { pageFor }, h(TableList, { table: 'visits.visit' }))
  const [kind, row] = id.split('/')
  return h(RecordPagesProvider, { pageFor: pageFor }, row && LINKED[kind]
    ? h(LinkedRecords, { table: LINKED[kind], row, key: id })
    : h(Visit, { id, key: id }))
}

const LINKED = { site: 'visits.site', person: 'Person' }
/** Where this page opens a visit or a site it links to; any other record opens where the platform opens it. */
const pageFor = (table, id) => table === 'visits.visit' ? `#${encodeURIComponent(id)}` : table === 'visits.site' ? `#site/${encodeURIComponent(id)}` : undefined

createRoot(document.getElementById('root')).render(h(Page))
