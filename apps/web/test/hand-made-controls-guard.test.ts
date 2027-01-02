// Screens stay on the UI kit (#1990, CLAUDE.md § UI rules): a screen takes its buttons, fields, windows, menus and tabs
// from @featherbase/ui-kit, never makes its own. This guard reads source, like record-links-guard.test.ts. It counts, per
// file and per kind, the controls still drawn by hand: the counts below may only go down, and no other file may have one.
// Converting a file lowers its count here in the same commit. What is counted, and the kit's part for each, is in
// apps/server/src/hand-made-controls.ts; `featherbase validate` shows a client's apps the same.
// The kit itself is not read: it is where the controls are made. Its tables are counted in screen-components-guard.test.ts.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { KIT_PARTS, handMadeControls, inPlaceOf, stockImports, type ControlKind } from 'server/src/hand-made-controls'

const ROOT = join(__dirname, '../../..')
type Counts = Partial<Record<ControlKind, number>>

/** The controls drawn by hand on 1-Jan-2027, when this check arrived, and the tables on 2-Jan-2027 (#1819): each file as
 *  main had it. */
const ALLOWED: Record<string, Counts> = {
  'apps/web/src/components/AccountChooser.tsx': { button: 5 },
  'apps/web/src/components/AccountSwitcherSection.tsx': { button: 3 },
  'apps/web/src/components/ActAs.tsx': { button: 2 },
  'apps/web/src/components/ActivityFeed.tsx': { button: 3 },
  'apps/web/src/components/AppLinkGroup.tsx': { button: 1 },
  'apps/web/src/components/AppRecordActions.tsx': { button: 1 },
  'apps/web/src/components/AppSwitcher.tsx': { button: 3, menu: 1 },
  'apps/web/src/components/ArchiveTable.tsx': { button: 4, window: 1 },
  'apps/web/src/components/BarControls.tsx': { button: 1, input: 1, menu: 2 },
  'apps/web/src/components/ChangePasswordModal.tsx': { button: 3, input: 2, window: 1 },
  'apps/web/src/components/ChangeRecord.tsx': { table: 1 },
  'apps/web/src/components/ChecklistView.tsx': { button: 10, input: 1, window: 1 },
  'apps/web/src/components/ChildGrid.tsx': { input: 2, button: 4, table: 1 },
  'apps/web/src/components/ColumnCards.tsx': { button: 4, input: 2 },
  'apps/web/src/components/ColumnParts.tsx': { button: 7, input: 1 },
  'apps/web/src/components/CommandPalette.tsx': { button: 4, input: 1, window: 1, menu: 1 },
  'apps/web/src/components/FormArrangement.tsx': { button: 5, menu: 1 },
  'apps/web/src/components/FormView.tsx': { button: 17, input: 1 },
  'apps/web/src/components/HomePageView.tsx': { button: 1 },
  'apps/web/src/components/HomeRecall.tsx': { button: 5 },
  'apps/web/src/components/ImportOverview.tsx': { button: 2, input: 1 },
  'apps/web/src/components/ImportRunHistory.tsx': { button: 1 },
  'apps/web/src/components/ImportTargetPicker.tsx': { input: 2, button: 3 },
  'apps/web/src/components/JobMonitor.tsx': { button: 1, table: 1 },
  'apps/web/src/components/LayoutSwitch.tsx': { button: 1 },
  'apps/web/src/components/LinkControl.tsx': { button: 2 },
  'apps/web/src/components/LinkTickList.tsx': { button: 7, input: 2 },
  'apps/web/src/components/ListRows.tsx': { button: 1, table: 1 },
  'apps/web/src/components/ListTicks.tsx': { button: 1 },
  'apps/web/src/components/ListView.tsx': { button: 4, table: 1 },
  'apps/web/src/components/MergePerson.tsx': { button: 2 },
  'apps/web/src/components/NamingControl.tsx': { input: 2 },
  'apps/web/src/components/OpenRecord.tsx': { button: 4 },
  'apps/web/src/components/PasteColumns.tsx': { button: 5 },
  'apps/web/src/components/PersonSignInMethods.tsx': { button: 1, window: 1 },
  'apps/web/src/components/PurgeDialog.tsx': { input: 1, button: 2, window: 1 },
  'apps/web/src/components/RecentStrip.tsx': { button: 1 },
  'apps/web/src/components/RecordCards.tsx': { button: 1 },
  'apps/web/src/components/RenameTable.tsx': { button: 3, input: 1, window: 1 },
  'apps/web/src/components/ReportView.tsx': { button: 4, input: 1 },
  'apps/web/src/components/RowMap.tsx': { button: 4 },
  'apps/web/src/components/RowMenu.tsx': { button: 2, menu: 1 },
  'apps/web/src/components/RowPane.tsx': { button: 4 },
  'apps/web/src/components/ShortcutTeaching.tsx': { button: 7, window: 1 },
  'apps/web/src/components/SidebarAside.tsx': { button: 1 },
  'apps/web/src/components/SidebarDefaults.tsx': { button: 1 },
  'apps/web/src/components/SidebarPersonal.tsx': { button: 1 },
  'apps/web/src/components/SidebarQuestions.tsx': { button: 1 },
  'apps/web/src/components/SidebarRail.tsx': { button: 1, menu: 1 },
  'apps/web/src/components/SidebarSections.tsx': { button: 1 },
  'apps/web/src/components/SidebarStarred.tsx': { button: 1 },
  'apps/web/src/components/SidewaysMenu.tsx': { button: 2, input: 1, menu: 1 },
  'apps/web/src/components/SignInPanel.tsx': { button: 2 },
  'apps/web/src/components/TableDefaultDialog.tsx': { button: 1 },
  'apps/web/src/components/TableNaming.tsx': { button: 1 },
  'apps/web/src/components/TableSettings.tsx': { button: 1 },
  'apps/web/src/components/TableSettingsAccess.tsx': { button: 3 },
  'apps/web/src/components/TableSettingsColumns.tsx': { button: 7, input: 4, window: 1 },
  'apps/web/src/components/TableViews.tsx': { button: 3, input: 1, window: 1 },
  'apps/web/src/components/TopBar.tsx': { button: 6, menu: 1 },
  'apps/web/src/components/ViewAs.tsx': { button: 6, input: 1, window: 2 },
  'apps/web/src/components/WhoYouAre.tsx': { button: 2, menu: 4 },
  'apps/web/src/components/WhyMap.tsx': { button: 1 },
  'apps/web/src/components/WorkedOut.tsx': { button: 1 },
  'apps/web/src/components/WorkflowActions.tsx': { button: 1 },
  'apps/web/src/gallery/RelationalExamples.tsx': { table: 1 },
  'apps/web/src/pages/AccessLayouts.tsx': { button: 2, table: 1 },
  'apps/web/src/pages/AccessTokens.tsx': { button: 1, window: 1, tabs: 1 },
  'apps/web/src/pages/AdminLayout.tsx': { button: 1 },
  'apps/web/src/pages/AllTables.tsx': { button: 1 },
  'apps/web/src/pages/Apps.tsx': { button: 1, table: 1 },
  'apps/web/src/pages/ConnectSource.tsx': { button: 1 },
  'apps/web/src/pages/ImportBatches.tsx': { button: 3 },
  'apps/web/src/pages/ImportWizard.tsx': { button: 18, input: 4, table: 1 },
  'apps/web/src/pages/Jobs.tsx': { button: 1 },
  'apps/web/src/pages/Login.tsx': { input: 6, button: 5 },
  'apps/web/src/pages/PrintView.tsx': { button: 1, table: 1 },
  'apps/web/src/pages/RemoveApp.tsx': { table: 1 },
  'apps/web/src/pages/ResetPassword.tsx': { input: 2, button: 1 },
  'apps/web/src/pages/SetPassword.tsx': { input: 3, button: 1 },
  'apps/web/src/pages/SourceBrowser.tsx': { input: 4, button: 3, table: 1 },
  'apps/web/src/pages/Starred.tsx': { button: 2 },
  'apps/web/src/pages/TableBuilder.tsx': { button: 7, input: 5, table: 2 },
  'apps/web/src/pages/TableMerge.tsx': { button: 1, table: 1 },
  'apps/web/src/pages/WaitingForAccess.tsx': { button: 1 },
  'example-apps/tickets/src/CaseFile.tsx': { button: 27, input: 1, textarea: 3, menu: 2, tabs: 1 },
  'example-apps/tickets/src/CreateTicket.tsx': { window: 1, button: 3, input: 1, textarea: 1 },
  'example-apps/tickets/src/covered-rows.tsx': { button: 1, table: 1 },
  'example-apps/tickets/src/main.tsx': { button: 5, input: 1 },
  'example-apps/tickets/src/rules.tsx': { button: 9, input: 3, textarea: 1, table: 1 },
  'example-apps/tickets/src/ticket-fields.tsx': { textarea: 1, input: 3 },
}

const SCREENS = ['apps/web/src', 'example-apps', 'client-apps/made_up_client', 'packages']
const screens = () => execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', ...SCREENS], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter((file) => /\.(tsx|jsx)$/.test(file) && !file.startsWith('packages/ui-kit/')
    && !/\.(test|stories)\.|(^|\/)(test|tests|e2e|dist)\//.test(file) && existsSync(join(ROOT, file)))
const source = (file: string) => (existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), 'utf8') : '')
const kinds = Object.keys(KIT_PARTS) as ControlKind[]

test('no screen draws a control by hand beyond what was there when this check arrived', () => {
  const grown = screens().flatMap((file) => {
    const found = handMadeControls(source(file))
    return kinds.filter((kind) => (found[kind] ?? 0) > (ALLOWED[file]?.[kind] ?? 0))
      .map((kind) => `${file} draws its own ${KIT_PARTS[kind].drawn}: ${found[kind]}, ${ALLOWED[file]?.[kind] ?? 0} allowed: ${inPlaceOf(kind)}; if the kit lacks it, add it to the kit`)
  })
  expect(grown).toEqual([])
})

test('a file that draws fewer by hand has its allowance lowered, so the counts only go down', () => {
  const stale = Object.entries(ALLOWED).flatMap(([file, allowed]) => {
    const found = handMadeControls(source(file))
    return kinds.filter((kind) => (found[kind] ?? 0) < (allowed[kind] ?? 0)).map((kind) => `${file}: ${kind} is ${found[kind] ?? 0} now, ${allowed[kind]} allowed. Lower it`)
  })
  expect(stale).toEqual([])
})

test('no screen imports a stock component: the kit restyles it once, for every screen', () => {
  expect(screens().flatMap((file) => stockImports(source(file)).map((from) => `${file} imports ${from}. Use the part @featherbase/ui-kit exports; if it lacks one, add it to the kit`))).toEqual([])
})
