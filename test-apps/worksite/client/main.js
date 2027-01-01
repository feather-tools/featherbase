// #2001: a made-up app whose Tables carry a Lookup (a project's client's city) and a Count (a project's tasks). Its
// page places the platform's list of Projects, naming only the Table: the list draws both from the Table's
// description. React and the UI kit come from the platform at run time, so this page needs no build of its own.
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { TableList } from '@featherbase/ui-kit'

createRoot(document.getElementById('projects')).render(createElement(TableList, { table: 'worksite.project' }))
