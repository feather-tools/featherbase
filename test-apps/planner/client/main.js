// #1663: a package's page showing the platform's board, calendar and timeline of its Jobs. No build: React and the kit
// come from the platform's import map, and the kit's page client signs in by the cookie. The page names only the Table.
import { createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { Board, Calendar, Timeline } from '@featherbase/ui-kit'

const part = (testid, heading, child) =>
  h('section', { 'data-testid': testid, style: { marginBottom: '2rem' } }, h('h2', null, heading), child)

createRoot(document.getElementById('root')).render(h('div', null,
  part('planner-board', 'Board', h(Board, { table: 'planner.job' })),
  part('planner-calendar', 'Calendar', h(Calendar, { table: 'planner.job' })),
  part('planner-timeline', 'Timeline', h(Timeline, { table: 'planner.job' })),
))
