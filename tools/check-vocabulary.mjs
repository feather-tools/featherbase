#!/usr/bin/env node
/**
 * CI check: retired product words must not creep back (#485).
 *
 * Scans tracked text files under apps/<app>/.../src, the UI kit and SDK, the app folders, openspec/,
 * docs/ and the root *.md files for each word in RETIRED_WORDS (whole word, any case) and
 * prints the file, the line and the word to use instead. A word that is retired only in one
 * sense, as "package" is for an app (ADR 0033), lists the phrases that carry that sense; a
 * phrase is found even when it runs over a line's end.
 *
 * A line passes when it matches one of that word's allowLines patterns, or
 * carries an explicit `vocabulary-allow` comment. Files in SKIP_FILES are
 * frozen history or the glossary's own "Avoid" line, and are not scanned.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Add a retired word here: what to flag, what to say instead, and which lines
// legitimately use it (someone else's product, not ours). `phrases` replaces the
// whole-word match; `skipFiles` are files this word's rule does not read.
const PACKAGE_AS_APP = [
  String.raw`package['’]s\s+(own\s+)?(page|list|form|screen|sidebar|table|rule|record|role|title|address|picker|board|calendar|timeline)s?`,
  String.raw`packages['’]\s+(page|list|form|screen|table|rule|record|role)s?`,
  String.raw`package\s+pages?`,
  String.raw`(any|another|no|other)\s+packages?`,
]
export const RETIRED_WORDS = [
  {
    word: 'Desk',
    replacement: 'Admin',
    allowLines: [/Frappe'?s Desk/i, /(Help|Service) ?Desk/i, /formerly Frappe/i],
  },
  {
    word: 'package (for an app)',
    replacement: 'app',
    allowLines: [],
    phrases: PACKAGE_AS_APP,
    // #1744 is rewriting the two kit files; take them off this list once it has landed.
    skipFiles: [/^openspec\/changes\/archive\//, /^packages\/ui-kit\/src\/Record(Link|Picker)\.tsx$/],
  },
]

const IN_SCOPE = [/^apps\/.+\/src\//, /^packages\/(ui-kit|sdk)\//, /^(client|example|test)-apps\//, /^openspec\//, /^docs\//, /^[^/]+\.md$/]
const SKIP_FILES = [/^CONTEXT\.md$/]
const ALLOW_MARK = /vocabulary-allow/

export function inScope(file) {
  return IN_SCOPE.some((re) => re.test(file)) && !SKIP_FILES.some((re) => re.test(file))
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// What starts a line without being its words: a comment's or a quote's mark.
const LINE_LEAD = /^\s*(?:\/\/|\/?\*+|--|#+|>)?\s*/

/** Findings for one file's text: [{ line, word, replacement, text }]. */
export function scan(text, file = '') {
  const out = []
  const lines = text.split('\n')
  for (const { word, replacement, allowLines, phrases, skipFiles = [] } of RETIRED_WORDS) {
    if (skipFiles.some((re) => re.test(file))) continue
    const re = phrases
      ? new RegExp(`(?<![\\w/-])(${phrases.join('|')})(?![\\w/-]|\\.\\w)`, 'i')
      : new RegExp(`\\b${escape(word)}\\b`, 'i')
    lines.forEach((line, i) => {
      if (ALLOW_MARK.test(line) || allowLines.some((a) => a.test(line))) return
      const next = phrases && lines[i + 1] !== undefined ? ` ${lines[i + 1].replace(LINE_LEAD, '')}` : ''
      const at = (re.test(line) ? line : line + next).search(re)
      if (at < 0 || at >= line.length) return
      out.push({ line: i + 1, word, replacement, text: line })
    })
  }
  return out.sort((a, b) => a.line - b.line)
}

function main() {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0').filter(Boolean).filter(inScope)
  const findings = []
  for (const f of files) {
    let buf
    try { buf = fs.readFileSync(path.join(root, f)) } catch { continue }
    if (buf.includes(0)) continue // binary
    for (const hit of scan(buf.toString('utf8'), f)) findings.push({ file: f, ...hit })
  }
  if (findings.length) {
    console.error(`check-vocabulary: ${findings.length} retired word(s) found:`)
    for (const h of findings) {
      console.error(`  ${h.file}:${h.line}  "${h.word}" → use "${h.replacement}"`)
      console.error(`      ${h.text.trim()}`)
    }
    console.error('\nReplace the word. If the line means someone else\'s product, or an npm or built package, add a')
    console.error('`vocabulary-allow` comment to it (see tools/check-vocabulary.mjs).')
    process.exit(1)
  }
  console.log(`check-vocabulary: ${files.length} files clean`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main()
