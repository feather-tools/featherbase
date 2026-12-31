// A person's choice follows them to every device (#1800, CLAUDE.md § UI rules): a page keeps it with useSavedChoice
// (@featherbase/ui-kit), never in the browser with code of its own. This guard reads source, like
// record-links-guard.test.ts. It counts, per file, the writes to the browser's storage: only the files below may make
// them, each for its reason, and their counts only go down. `featherbase validate` shows a client's apps the same.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { browserWrites } from 'server/src/browser-writes'

const ROOT = join(__dirname, '../../..')

/** What is not a person's choice, or can't wait for the server. */
const ALLOWED: Record<string, { writes: number; why: string }> = {
  'apps/web/src/lib/api.ts': { writes: 2, why: 'who is signed in' },
  'apps/web/src/pages/Login.tsx': { writes: 2, why: 'before signing in there is nobody to keep it for: the page to open next, and the id a sign-in service last gave' },
  'apps/web/src/pages/FirstRunSetup.tsx': { writes: 1, why: 'the offer to set up, passed from the sign-in page to the next one' },
  'apps/web/src/lib/viewing-as.ts': { writes: 1, why: 'who is being viewed as, for every tab' },
  'apps/web/src/components/ViewAs.tsx': { writes: 1, why: 'tells the other tabs that View as changed' },
  'packages/ui-kit/src/LookOnly.tsx': { writes: 1, why: 'tells the other tabs that View as changed' },
  'packages/sdk/src/app-client.ts': { writes: 2, why: 'who is being viewed as, for every tab' },
  'packages/ui-kit/src/tab-memory.ts': { writes: 1, why: "what the browser remembers of a person, which useSavedChoice itself draws from" },
  'apps/web/src/lib/theme.ts': { writes: 1, why: 'a copy of the server-kept theme, painted before any script has loaded' },
  'apps/web/src/lib/recents.ts': { writes: 1, why: 'the trail of what was opened: a record, not a choice' },
  'packages/ui-kit/src/SavedViews.tsx': { writes: 2, why: 'how often a filter was used in this browser: a count, not a choice' },
  'apps/web/src/components/RecordNav.tsx': { writes: 1, why: "the tab's place in the list a record was opened from" },
  'apps/web/src/lib/own-page.ts': { writes: 1, why: 'the address this tab was just sent on from, so it is never sent back and forth' },
  'apps/web/src/lib/import-session.ts': { writes: 1, why: 'an import not yet run' },
  'packages/ui-kit/src/unsent-words.ts': { writes: 1, why: 'words not yet sent, and kept off the server until they are' },
  'apps/web/src/lib/warehouse.ts': { writes: 1, why: 'a copy form not yet sent' },
  'apps/web/src/gallery/PrototypeApp.tsx': { writes: 1, why: 'a prototype, with no server behind it' },
}

const sources = () => execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'apps/web/src', 'client-apps', 'example-apps', 'packages'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter((file) => /\.(ts|tsx|js|jsx|mjs)$/.test(file) && !/\.(test|stories)\.|(^|\/)(test|tests|e2e|dist|platform-suite)\//.test(file) && existsSync(join(ROOT, file)))
const writesIn = (file: string) => (existsSync(join(ROOT, file)) ? browserWrites(readFileSync(join(ROOT, file), 'utf8')).length : 0)

test("no page keeps a person's choice in the browser by hand", () => {
  const grown = sources().map((file) => ({ file, writes: writesIn(file), allowed: ALLOWED[file]?.writes ?? 0 })).filter((f) => f.writes > f.allowed)
  expect(grown.map((f) => `${f.file}: ${f.writes} write(s) to the browser's storage, ${f.allowed} allowed — a person's choice is kept with useSavedChoice`)).toEqual([])
})

test('a file that writes less has its allowance lowered, so the count only goes down', () => {
  expect(Object.entries(ALLOWED).filter(([file, { writes }]) => writesIn(file) < writes).map(([file, { writes }]) => `${file}: ${writesIn(file)} now, ${writes} allowed — lower it`)).toEqual([])
})
