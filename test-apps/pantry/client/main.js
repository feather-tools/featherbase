// #1665: the pantry's page places the platform's list of its Items, naming only the Table. React and the UI kit come
// from the platform at run time: the server writes the import map into index.html (ADR 0030 §4), so this page needs
// no build of its own.
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { SavedReport, TableImport, TableList } from '@featherbase/ui-kit'

// #1666: `?report=<name>` places a saved report under the list, by its name alone.
const asked = new URLSearchParams(location.search)
const report = asked.get('report')

createRoot(document.getElementById('stock')).render([
  createElement(TableList, { key: 'list', table: 'pantry.item' }),
  report && createElement(SavedReport, { key: 'report', name: report }),
  // #1667: `?import` places importing a spreadsheet into the same Items.
  asked.has('import') && createElement(TableImport, { key: 'import', table: 'pantry.item' }),
])
