// #1670: a package's page placing the platform's record and person picker. No build: React and the kit come from the
// platform's import map, and the kit's page client signs in by the cookie. The visit is named in the address
// (`#VIS-1`); the page reads it, lets the person pick its site and lead, and saves with their own rights.
import { createElement as h, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PersonPicker, RecordPicker, Writes, usePlatform, usePlatformChange, usePlatformRead } from '@featherbase/ui-kit'

const VISITS = '/api/table/visits.visit'

function Visit({ id }) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const at = `${VISITS}/${encodeURIComponent(id)}`
  const visit = usePlatformRead(at)
  const [site, setSite] = useState(null)
  const [lead, setLead] = useState(null)
  const [said, setSaid] = useState('')
  useEffect(() => { if (visit.data) { setSite(visit.data.site ?? null); setLead(visit.data.lead ?? null) } }, [visit.data])
  if (visit.error) return h('p', { role: 'alert' }, 'This visit could not be read.')
  if (!visit.data) return h('p', null, 'Loading…')
  async function save() {
    setSaid('')
    try {
      await calls.patch(at, { site, lead, updated_at: visit.data.updated_at })
      await changed(at)
      setSaid('Saved')
    } catch (err) {
      setSaid(err.status ? err.message : 'Save failed')
    }
  }
  return h('section', { 'data-testid': 'visit-form', style: { display: 'grid', gap: '0.75rem' } },
    h('h2', null, visit.data.title),
    h('label', null, 'Site', h(RecordPicker, { table: 'visits.site', name: 'site', label: 'Site', value: site, onChange: setSite })),
    h('label', null, 'Lead', h(PersonPicker, { name: 'lead', label: 'Lead', value: lead, onChange: setLead })),
    h(Writes, null, h('button', { type: 'button', onClick: save, 'data-testid': 'visit-save' }, 'Save')),
    said && h('p', { role: 'status', 'data-testid': 'visit-said' }, said),
  )
}

function Page() {
  const [id, setId] = useState(decodeURIComponent(location.hash.slice(1)))
  useEffect(() => {
    const moved = () => setId(decodeURIComponent(location.hash.slice(1)))
    addEventListener('hashchange', moved)
    return () => removeEventListener('hashchange', moved)
  }, [])
  return id ? h(Visit, { id, key: id }) : h('p', null, 'Name a visit in the address, as #VIS-1.')
}

createRoot(document.getElementById('root')).render(h(Page))
