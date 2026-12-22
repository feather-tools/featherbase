// #1663: a package's page showing the platform's board of its Jobs. No build: React and the kit come from the
// platform's import map, and the kit's page client signs in by the cookie. The page names only the Table.
import { createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { Board } from '@featherbase/ui-kit'

createRoot(document.getElementById('root')).render(
  h('section', { 'data-testid': 'planner-board' }, h(Board, { table: 'planner.job' })),
)
