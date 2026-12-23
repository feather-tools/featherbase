// #1665, #1667: the pantry's page places the platform's list of its Items, and importing into them, naming only the
// Table. React and the UI kit come from the platform at run time: the server writes the import map into index.html
// (ADR 0030 §4), so this page needs no build of its own.
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { TableImport, TableList } from '@featherbase/ui-kit'

createRoot(document.getElementById('stock')).render(createElement(TableList, { table: 'pantry.item' }))
createRoot(document.getElementById('import')).render(createElement(TableImport, { table: 'pantry.item' }))
