// #1410 (ADR 0032): the empty document a runtime page is drawn in. The shell frames it, then hands it the page over
// one port (apps/web/src/page-frame). It holds nothing of anyone's, so it is the same for everybody.
import type { Context, Hono } from 'hono'
import { PAGE_FRAME } from 'shared'
import { MODULES_ROUTE, modulesManifest, platformModulesMarkup, type ModulesManifest } from './platform-modules'

function pageFrameDocument(manifest: ModulesManifest): string {
  const file = (name: string) => `${MODULES_ROUTE}/${manifest.version}/${name}`
  // The page look's classes sit above the kit's own layer, whose reset would otherwise undo them, and below the page's own style.
  return `<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">`
    + `${platformModulesMarkup(manifest)}<style>@import url("${file('page-look.css')}") layer(look);`
    + `body{background:transparent;color:var(--color-ink);font-family:var(--font-sans);padding:4px}`
    + `[data-header],fb-action,fb-column{display:none!important}fb-list,fb-form{display:block}</style>`
    + `<script src="${file('page-look.js')}"></script><script type="module" src="${file('page-frame.js')}"></script></head><body></body></html>`
}

export function servePageFrame(app: Hono<any>, dir?: string): void {
  app.get(PAGE_FRAME, (c: Context) => {
    const manifest = modulesManifest(dir)
    if (!manifest) return c.text('The platform\'s modules are not built. Run: pnpm --filter web build:modules', 503)
    return c.html(pageFrameDocument(manifest), 200, { 'Cache-Control': 'no-cache' })
  })
}
