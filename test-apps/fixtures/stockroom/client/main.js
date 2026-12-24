// #1768: a made-up app that keeps its page after a `?`, and learns its sidebar's counts from a read of its own.
// #1800: whether its items are tiles or a list is the person's own choice.
// It follows Back and Forward (`popstate`), and says so with its rows; until the read answers, it gives none.
// No build: React and the kit come from the platform's import map.
import { createElement as h, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useSavedChoice, useSidebarRows } from '@featherbase/ui-kit'

const PAGES = [['all', 'Everything', 'list'], ['Shelves', 'On Shelves', 'layers'], ['Boxes', 'In Boxes', 'box']]
const pageInAddress = () => new URLSearchParams(location.search).get('page') ?? 'all'

function Stockroom() {
  const [items, setItems] = useState(null)
  const [page, setPage] = useState(pageInAddress)
  const [layout, setLayout] = useSavedChoice('layout', 'List', { valid: ['List', 'Tiles'] })
  useEffect(() => {
    void fetch('/api/table/stockroom.item?fields=["row_id","item_name","place"]').then((answer) => answer.json()).then(({ data }) => setItems(data))
  }, [])
  useEffect(() => {
    const follow = () => setPage(pageInAddress())
    addEventListener('popstate', follow)
    return () => removeEventListener('popstate', follow)
  }, [])
  const on = (key) => (items ?? []).filter((item) => key === 'all' || item.place === key)
  useSidebarRows(items && {
    followsAddress: true,
    sections: [{ id: 'places', title: 'Places', icon: 'layers', items: PAGES.map(([key, label, icon]) => ({ label, icon, address: `?page=${key}`, count: on(key).length })) }],
  })
  return h('div', { className: 'page' },
    h('featherbase-sidebar', { 'aria-label': 'Stockroom' }),
    h('main', null,
      h('h1', null, PAGES.find(([key]) => key === page)?.[1] ?? 'Everything'),
      h('button', { onClick: () => setLayout((now) => (now === 'List' ? 'Tiles' : 'List')) }, `Shown as: ${layout}`),
      items ? h('ul', { 'data-layout': layout }, on(page).map((item) => h('li', { key: item.row_id }, item.item_name))) : h('p', null, 'Loading…')))
}

// The theme the person sees, said on the page's root by the platform and announced on each change.
const paint = () => { document.documentElement.dataset.theme = document.documentElement.getAttribute('data-featherbase-theme') ?? 'light' }
paint()
addEventListener('featherbase:theme-change', paint)
createRoot(document.getElementById('root')).render(h(Stockroom))
