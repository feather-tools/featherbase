// #1960: what an open page asks to know that the site was updated under it, what an app's address says while the site
// switches over, and what the log keeps of a page that stopped working.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import * as z from 'zod'
import type { PageCrash, SiteVersion } from 'shared'
import { activeRuntimeVersions } from './app-lifecycle'
import { AppError } from './errors'
import { modulesManifest } from './platform-modules'
import { appsUpdating } from './runtime-packages'
import { BAR_SCRIPT, barAddress } from './runtime-shell'

const files = new Map<string, SiteVersion['files']>()
/** The files the web app in `webDist` is made of now. They don't change while a server runs: an update is a new one. */
function filesOf(webDist: string): SiteVersion['files'] {
  const known = files.get(webDist)
  if (known) return known
  const index = path.join(webDist, 'index.html')
  const entry = webDist && existsSync(index) ? /<script\b[^>]*\bsrc="(\/assets\/[^"]+)"/.exec(readFileSync(index, 'utf8')) : null
  const bar = barAddress(webDist)
  const now = { admin: entry?.[1] ?? null, bar: bar === BAR_SCRIPT ? null : bar, modules: modulesManifest()?.version ?? null }
  files.set(webDist, now)
  return now
}

export async function siteVersion(webDist: string): Promise<SiteVersion> {
  return { files: filesOf(webDist), apps: await activeRuntimeVersions(), updating: (await appsUpdating()).length > 0 }
}

/** What an app's address shows while its new version is in place and this server still runs the one before. It asks
 *  again by itself, with no script, until the app answers. */
export const SITE_UPDATING_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="3"><title>Back in a moment</title></head>
    <body style="font:16px system-ui;background:#f4f5f6;color:#1c2126;margin:0;padding:8vw"><main role="status" style="max-width:36rem;margin:auto;background:white;border:1px solid #ebeef0;border-radius:8px;padding:2rem">
    <h1>Back in a moment</h1><p>The site is being updated. This page opens by itself as soon as it is ready.</p></main></body></html>`

// A browser's own words for what code did wrong. Any other message may quote a record, so it is left out.
const KNOWN = /^Minified React error #\d+|^Element type is invalid|^Cannot (?:read|set) propert(?:y|ies) of (?:undefined|null)|is not (?:a function|a constructor|defined|iterable)|^Maximum (?:call stack|update depth)|^Rendered (?:more|fewer) hooks|dynamically imported module/
/** A place in a served script: its file without the query, its line and column. */
const PLACE = /(\/(?:assets|src|featherbase|[a-z][a-z0-9_]*)\/[\w./@-]+\.(?:js|ts|tsx|mjs))(?:\?[^:\s)]*)?:(\d+):(\d+)/g
const PAGE_KIND = /^\/[\w./$-]*$/
const crashSchema = z.object({ message: z.string(), stack: z.string(), page: z.string().max(300).regex(PAGE_KIND) })

/** What the log keeps of a page that stopped working: what went wrong, where in the code and on which kind of page. */
export function crashForTheLog(body: unknown) {
  const parsed = crashSchema.safeParse(body)
  if (!parsed.success) throw new AppError('ValidationError', 'Expected { message, stack, page }')
  const { message, stack, page }: PageCrash = parsed.data
  return {
    what: KNOWN.exec(message.slice(0, 2000))?.[0] ?? 'an error in other words',
    page,
    at: [...stack.slice(0, 20_000).matchAll(PLACE)].slice(0, 8).map(([, file, line, column]) => `${file}:${line}:${column}`),
  }
}
