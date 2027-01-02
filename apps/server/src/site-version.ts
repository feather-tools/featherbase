// #1960: what an open page asks to know that the site was updated under it, what an app's address says while the site
// switches over, and what the log keeps of a page that stopped working.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import * as z from 'zod'
import { PAGE_CRASH_LIMITS, type PageCrash, type SiteVersion } from 'shared'
import { activeRuntimeVersions } from './app-lifecycle'
import { AppError } from './errors'
import { modulesManifest } from './platform-modules'
import { sql } from './db'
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

const waits = new Map<string, { began: number; asked: number }>()
/** What an app's address shows while its new version is in place and this server still runs the one before. It asks
 *  again by itself, with no script, until the app answers: after 3 seconds, and the longer it takes the less often, up
 *  to a minute, for an update that stopped half way. */
export function siteUpdatingPage(app: string, now = Date.now()): string {
  const before = waits.get(app)
  // Nobody asked for two minutes: that was another update.
  const began = before && now - before.asked < 120_000 ? before.began : now
  waits.set(app, { began, asked: now })
  const wait = Math.min(60, Math.max(3, Math.round((now - began) / 10_000)))
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="${wait}"><title>Back in a moment</title></head>
    <body style="font:16px system-ui;background:#f4f5f6;color:#1c2126;margin:0;padding:8vw"><main role="status" style="max-width:36rem;margin:auto;background:white;border:1px solid #ebeef0;border-radius:8px;padding:2rem">
    <h1>Back in a moment</h1><p>The site is being updated. This page opens by itself as soon as it is ready.</p></main></body></html>`
}

// A browser's own words for what code did wrong. Any other message may quote a record, so it is left out.
const KNOWN = /^Minified React error #\d{1,4}|^Element type is invalid|^Cannot (?:read|set) propert(?:y|ies) of (?:undefined|null)|is not (?:a function|a constructor|defined|iterable)|^Maximum (?:call stack|update depth)|^Rendered (?:more|fewer) hooks|dynamically imported module/
/** A place in a served script: its file without the query, its line and column. */
const PLACE = /(?:https?:\/\/[^/\s)]+)?(\/[\w./@-]+\.m?js)(?:\?[^:\s)]*)?:(\d{1,7}):(\d{1,7})/g
/** The words the kinds of page are made of: the Admin's (web's own test checks its router against these), and the bar's. */
export const PAGE_WORDS = new Set((
  '$action $name $person $table access access-tokens account act-as-sessions admin all-tables apps calendar ' +
  'checklist connect connected-apps copy dashboard explore featherbase find-person first-sign-in gantt glossary ' +
  'home import imports instance-health jobs kanban leavers-who-can-sign-in link-motherduck-accounts login merge ' +
  'naming new new-table oauth-callback page people person print prototype remove report reset-password row run ' +
  'script-report set-password settings setup sign-in-methods source table view waiting-for-access $app $bar ' +
  '$record questions-and-notes starred unavailable').split(' '))

/** The kind of page, where it is one there is: a report is made in a browser, and may hold anything. */
function pageKind(page: string, apps: string[]): string {
  const known = page.split('/').every((word, at) => !word || PAGE_WORDS.has(word) || (at === 1 && apps.includes(word)))
  return page.startsWith('/') && page.length <= 200 && known ? page : 'another page'
}

/** A served script by a name this site gave it. A page from before an update names files that are gone: of those the
 *  hash stays, which finds the build they were in. */
function scriptName(file: string, webDist: string, apps: string[]): string {
  const [, top, ...rest] = file.split('/')
  if (file === '/featherbase/bar.js') return file
  if (top === 'assets') {
    if (rest.length === 1 && webDist && existsSync(path.join(webDist, 'assets', rest[0]!))) return file
    return `/assets/gone${/-[\w-]{8}\.js$/.exec(file)?.[0] ?? ''}`
  }
  if (top === 'featherbase' && rest[0] === 'modules') return 'a module of the platform'
  return apps.includes(top!) ? (rest.join('/') === 'main.js' ? file : `another script of ${top}`) : 'another script'
}

const crashSchema = z.object({ message: z.string().max(PAGE_CRASH_LIMITS.message), stack: z.string().max(PAGE_CRASH_LIMITS.stack), page: z.string() })
/** Far above what it takes to hold the longest report there is, however its letters are written. */
export const CRASH_REPORT_BYTES = 32 * 1024

const REPORTS_A_MINUTE = 10
const reported = new Map<string, { minute: number; count: number }>()
/** For tests: forget who reported what. */
export const forgetReports = () => reported.clear()
/** Whether the log takes one more report from this person: a page tells once, so more than a few are not pages'. */
export function takesReport(person: string, now = Date.now()): boolean {
  const minute = Math.floor(now / 60_000), before = reported.get(person)
  const count = before?.minute === minute ? before.count + 1 : 1
  reported.set(person, { minute, count })
  return count <= REPORTS_A_MINUTE
}

/** What the log keeps of a page that stopped working: what went wrong, where in the code and on which kind of page. */
export async function crashForTheLog(body: unknown, webDist: string) {
  const parsed = crashSchema.safeParse(body)
  if (!parsed.success) throw new AppError('ValidationError', 'Expected { message, stack, page }')
  const { message, stack, page }: PageCrash = parsed.data
  const apps = (await sql`select name from installed_app`).map((row) => String(row.name))
  return {
    what: KNOWN.exec(message)?.[0] ?? 'an error in other words',
    page: pageKind(page, apps),
    at: [...stack.matchAll(PLACE)].slice(0, 8).map(([, file, line, column]) => `${scriptName(file!, webDist, apps)}:${line}:${column}`),
  }
}
