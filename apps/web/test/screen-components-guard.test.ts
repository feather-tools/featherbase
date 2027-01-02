// One way to show anything (#1819, ADR 0039): records are shown with the Record List, one record with the Record, and what
// is not a record with the Data List. This guard reads source, like hand-made-controls-guard.test.ts. It counts, per file,
// the uses of the older lists and record views that go, and the tables the kit itself still draws outside its shared
// parts. The counts below may only go down, and no other file may have one: a file that moves lowers its count here in
// the same commit. A screen's own hand-made tables are counted in hand-made-controls-guard.test.ts.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { withoutComments } from 'server/src/browser-writes'
import { handMadeControls } from 'server/src/hand-made-controls'

const ROOT = join(__dirname, '../../..')
const LIST = 'RecordList', RECORD = 'the record RecordList opens'

/** What goes, and what to use in its place. `of`: a name that something else has too counts only where it is taken from,
 *  or made in, this module. `module`: any import of the file counts, whatever it takes from it. */
const OLDER = {
  ListView: { use: LIST },
  TableList: { use: LIST },
  Board: { use: `${LIST}, whose layout Board it is`, of: /^(?:@featherbase\/ui-kit|\.{1,2}\/(?:.*\/)?Board)$/ },
  KanbanView: { use: `${LIST}, whose layout Board it is` },
  ListRows: { use: LIST, module: true },
  RecordCards: { use: `${LIST}, whose layout Cards it is`, module: true },
  FormView: { use: RECORD },
  TableForm: { use: RECORD },
  RecordPanel: { use: RECORD, of: /\/RowPane$/ },
} as const satisfies Record<string, { use: string; of?: RegExp; module?: true }>
type Older = keyof typeof OLDER
type Counts = Partial<Record<Older, number>>
const names = Object.keys(OLDER) as Older[]

/** How many times a file uses each older part; one it does not use is left out. Comments don't count. */
function olderParts(source: string): Counts {
  const code = withoutComments(source), found: Counts = {}
  const count = (pattern: string) => [...code.matchAll(new RegExp(pattern, 'g'))].length
  for (const name of names) {
    const { of, module } = OLDER[name] as { of?: RegExp; module?: true }
    if (of) {
      const taken = [...code.matchAll(/\bimport\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)].some(([, what, from]) => new RegExp(`\\b${name}\\b`).test(what!) && of.test(from!))
      if (!taken && !new RegExp(`\\bfunction ${name}\\b`).test(code)) continue
    }
    const uses = module ? count(`\\b(?:from|import)\\s*\\(?\\s*['"][^'"\\n]*\\/${name}['"]`)
      // Not a type given to another, `Pick<Board>`.
      : count(`(?<![\\w$])<${name}(?=[\\s/><])`)
    if (uses) found[name] = uses
  }
  return found
}

/** The older parts in use on 2-Jan-2027, when this check arrived. */
const ALLOWED: Record<string, Counts> = {
  'apps/web/src/components/ActionPreview.tsx': { ListRows: 1 },
  'apps/web/src/components/FormArrangement.tsx': { ListRows: 1 },
  'apps/web/src/components/KanbanView.tsx': { Board: 1 },
  'apps/web/src/components/ListView.tsx': { ListRows: 1, RecordCards: 1 },
  'apps/web/src/components/RecordCards.tsx': { ListRows: 1 },
  'apps/web/src/components/RowPane.tsx': { RecordPanel: 1 },
  'apps/web/src/gallery/PrototypeApp.tsx': { ListView: 1, FormView: 1 },
  'apps/web/src/page-frame/elements.tsx': { TableList: 1, TableForm: 1 },
  'apps/web/src/pages/ConnectSource.tsx': { FormView: 1 },
  'apps/web/src/pages/LeaversWhoCanSignIn.tsx': { ListView: 1 },
  'apps/web/src/pages/WaitingForAccess.tsx': { ListView: 2 },
  'apps/web/src/pages/WarehouseSource.tsx': { FormView: 1 },
  'apps/web/src/router.tsx': { ListView: 1, KanbanView: 1, FormView: 3, RecordPanel: 1 },
}

/** The parts of the kit that draw a table for every screen, and why each may. */
const SHARED_TABLES: Record<string, string> = {
  'packages/ui-kit/src/record-list/Rows.tsx': 'the Record List: its layout Table',
  'packages/ui-kit/src/DataList.tsx': 'the Data List',
  'packages/ui-kit/src/Grid.tsx': 'rows by columns of values that are stepped through, which the Figures Grid takes over',
}
/** The tables other files of the kit drew on 2-Jan-2027, when this check arrived. */
const KIT_TABLES: Record<string, number> = {
  'packages/ui-kit/src/QuestionsAndNotes.tsx': 1,
  'packages/ui-kit/src/ScriptReport.tsx': 1,
  'packages/ui-kit/src/SummaryReport.tsx': 1,
  'packages/ui-kit/src/TableList.tsx': 1,
  'packages/ui-kit/src/import/ColumnMatching.tsx': 1,
  'packages/ui-kit/src/import/SheetPreview.tsx': 1,
}

const listed = (...folders: string[]) => execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', ...folders], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter((file) => /\.(tsx|jsx)$/.test(file) && !/\.(test|stories)\.|(^|\/)(test|tests|e2e|dist)\//.test(file) && existsSync(join(ROOT, file)))
const source = (file: string) => (existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), 'utf8') : '')
const tables = (file: string) => handMadeControls(source(file)).table ?? 0

test('no file uses an older list or record view beyond what was there when this check arrived', () => {
  expect(listed('apps/web/src', 'example-apps', 'client-apps/made_up_client', 'packages').flatMap((file) => {
    const found = olderParts(source(file))
    return names.filter((name) => (found[name] ?? 0) > (ALLOWED[file]?.[name] ?? 0))
      .map((name) => `${file} uses ${name}: ${found[name]}, ${ALLOWED[file]?.[name] ?? 0} allowed: use ${OLDER[name].use}; if that lacks something, add it there`)
  })).toEqual([])
})

test('a file that uses fewer has its allowance lowered, so the counts only go down', () => {
  expect(Object.entries(ALLOWED).flatMap(([file, allowed]) => {
    const found = olderParts(source(file))
    return names.filter((name) => (found[name] ?? 0) < (allowed[name] ?? 0)).map((name) => `${file}: ${name} is ${found[name] ?? 0} now, ${allowed[name]} allowed. Lower it`)
  })).toEqual([])
})

test('the kit draws a table only in its shared parts, and elsewhere no more than when this check arrived', () => {
  const files = new Set([...listed('packages/ui-kit'), ...Object.keys(KIT_TABLES)])
  expect([...files].filter((file) => !(file in SHARED_TABLES) && tables(file) !== (KIT_TABLES[file] ?? 0))
    .map((file) => `${file} draws ${tables(file)} tables, ${KIT_TABLES[file] ?? 0} allowed: if more, use RecordList or DataList; if fewer, lower it`)).toEqual([])
  expect(Object.keys(SHARED_TABLES).filter((file) => !tables(file))).toEqual([])
})

test.each<[string, string, Counts]>([
  ['each older list, board and record view', '<ListView table={t} /><TableList\n table="a.b" /><KanbanView /><FormView></FormView><TableForm />', { ListView: 1, TableList: 1, KanbanView: 1, FormView: 1, TableForm: 1 }],
  ['one with a type of its rows', '<ListView<Row> table={t} />', { ListView: 1 }],
  ['what is taken from the files of the older list, now or later', "import { ListCell } from './ListRows'\nimport { RecordCards } from '../components/RecordCards'\nconst Later = lazy(() => import('./ListRows'))", { ListRows: 2, RecordCards: 1 }],
  ['the kit\'s separate board, from the kit or inside it', "import { Board, cx } from '@featherbase/ui-kit'\n<Board table={t} />", { Board: 1 }],
  ['the kit\'s separate board inside the kit', "import { Board } from './Board'\n<><Board /><Board /></>", { Board: 2 }],
  ['not a board a screen made itself, which is not this one', "import { Board } from './game/Chess'\n<Board />", {}],
  ['the Admin\'s record panel where it is made and where it is taken from', "import { PaneSplit, RecordPanel } from './components/RowPane'\n<RecordPanel />", { RecordPanel: 1 }],
  ['the Admin\'s record panel in its own file', 'export function RecordPanel() {}\n<RecordPanel nav={nav} />', { RecordPanel: 1 }],
  ['not the Record List\'s own panel, which has the same name', "import { RecordPanel } from '@featherbase/ui-kit'\n<RecordPanel />", {}],
  ['not the parts to use, a comment, a type or a longer name', "import { RecordList, DataList } from '@featherbase/ui-kit'\n<><RecordList table=\"a.b\" layouts={['board']} /><DataList /><ListViewHint /></> // <ListView />\nlet a: Pick<FormView, 'x'>", {}],
])('counts %s', (_, code, found) => {
  expect(olderParts(code)).toEqual(found)
})
