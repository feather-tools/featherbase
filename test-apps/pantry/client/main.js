// #1665: the pantry's page places the platform's list of its Items, naming only the Table. React and the UI kit come
// from the platform at run time: the server writes the import map into index.html (ADR 0030 §4), so this page needs
// no build of its own.
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { TableList } from '@featherbase/ui-kit'

createRoot(document.getElementById('stock')).render(createElement(TableList, { table: 'pantry.item' }))
