// An app that says as little as an app can: its page names its Table, and nothing else. What a person can do here, the
// platform brings: apps/web/tours/errands.tour.ts is an ordinary day in it. No build: React and the kit come from the
// platform's import map.
import { createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { RecordList, ToastProvider } from '@featherbase/ui-kit'

createRoot(document.getElementById('root')).render(h(ToastProvider, null, h(RecordList, { table: 'errands.errand' })))
