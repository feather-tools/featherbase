import { createRoot } from 'react-dom/client'
import { AppStart } from '@featherbase/sdk'
import { THEMES, THEME_CHANGE_EVENT, paintTheme, type Theme } from '@featherbase/ui-kit'
import { client } from './api'
import './style.css'

paintTheme('device')
window.addEventListener(THEME_CHANGE_EVENT, (event) => {
  const theme = (event as CustomEvent<{ theme: 'light' | 'dark' }>).detail?.theme
  if (theme === 'light' || theme === 'dark') paintTheme(theme)
})

createRoot(document.getElementById('root')!).render(
  <AppStart
    opening="Opening Tickets…"
    ready={async () => {
      const user = await client.signedIn<{ row_id: string; theme: Theme }>()
      paintTheme(THEMES.includes(user.theme) ? user.theme : 'device')
      return 'open'
    }}
    app={async () => {
      const { App } = await import('./App')
      return () => <App />
    }}
    noAccess={{ title: 'Tickets is not open to you', body: 'Ask an administrator for access.' }}
  />,
)
