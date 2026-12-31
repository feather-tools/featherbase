// #1669: two pages, My Day and Swaps, told apart by the address, as the app's sidebar rows name them.
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { TableList, setSidebarRows } from '@featherbase/ui-kit'

const myDay = new URLSearchParams(location.search).has('day')
// The list keeps its filters in the address, so the page says itself which row it is.
setSidebarRows({ sections: [], current: myDay ? '?day=today' : '?view=swaps' })
document.getElementById('title').textContent = myDay ? 'My Day' : 'Swaps'
createRoot(document.getElementById('page')).render(myDay ? 'Nothing is running.' : createElement(TableList, { table: 'shifts.swap' }))
