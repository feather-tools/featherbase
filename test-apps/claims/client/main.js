// #1772: a made-up app's own page, with four pages picked by `?view=`. Which of them a person may open is the
// platform's to say: a job names a page and the read behind it, the sidebar leaves out a closed page, and the
// platform draws the refusal over this page at a closed address. This file asks for nothing it wasn't told about.
import { createElement as h, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Card, EmptyState, PageHeader, RecordLink } from '@featherbase/ui-kit'
import { appClient } from '@featherbase/sdk'

const client = appClient('claims', '1.0.0')
const PAGES = {
  mine: { title: 'My Claims', read: 'my_claims', none: 'You have filed no claims yet.' },
  decide: { title: 'To Decide', read: 'to_decide', none: 'No claims are waiting for a decision.' },
  pay: { title: 'To Pay', read: 'to_pay', none: 'No approved claims are waiting to be paid.' },
  categories: { title: 'Categories', read: 'categories', none: 'No categories yet.' },
}

function Page({ view }) {
  const page = PAGES[view]
  const [answer, setAnswer] = useState(null)
  const [refused, setRefused] = useState('')
  useEffect(() => {
    setAnswer(null); setRefused('')
    if (page) client.read(page.read).then(setAnswer, (error) => setRefused(error.message))
  }, [view])
  if (!page) return h(EmptyState, { title: 'Claims', body: 'Choose a page from the sidebar.' })
  const rows = answer?.claims ?? answer?.categories ?? []
  return h('div', { 'data-testid': `claims-page-${view}`, style: { display: 'grid', gap: '1rem' } },
    h(PageHeader, { title: page.title }),
    refused ? h('p', { role: 'alert', 'data-testid': 'claims-refused' }, refused)
      : !answer ? h('p', null, 'Loading…')
        : rows.length === 0 ? h(EmptyState, { title: page.none })
          : h(Card, { className: 'p-4' }, h('ul', { style: { margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '0.5rem' } },
            rows.map((row) => h('li', { key: row.row_id, 'data-testid': 'claims-row', style: { display: 'flex', gap: '1rem', alignItems: 'baseline' } },
              answer.claims
                ? [h(RecordLink, { key: 'link', table: 'claims.claim', rowId: row.row_id, name: row.title }), h('span', { key: 'amount' }, `₹${row.amount}`), h('span', { key: 'status' }, row.status)]
                : h(RecordLink, { table: 'claims.category', rowId: row.row_id, name: row.category_name }))))))
}

function App() {
  const read = () => new URLSearchParams(location.search).get('view') ?? ''
  const [view, setView] = useState(read)
  useEffect(() => {
    const moved = () => setView(read())
    addEventListener('popstate', moved)
    return () => removeEventListener('popstate', moved)
  }, [])
  // A page of its own each time: nothing of the page before is drawn under the next one's title.
  return h(Page, { view, key: view })
}

createRoot(document.getElementById('root')).render(h(App))
