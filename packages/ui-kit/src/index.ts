// @featherbase/ui-kit (ADR 0037 §4): the platform's screen building blocks, for the platform's own
// screens and for every app's. There is one list, this file, and every name in it is public.
//
// An app's page gets the kit at run time from the platform (the import map the server writes
// into its index.html), so a fix reaches every app at the next deploy. `featherbase validate`
// refuses an import of a name this file does not export (apps/server/src/package-imports.ts reads it,
// following `export *`).
//
// A rename or removal is made outright: when a client moves its pin to a new platform commit,
// `featherbase validate` names each import to fix. A part that is still changing says so in a
// comment beside its export.

export { Button, buttonClasses, iconButtonClasses, touchLinkClasses, touchRowClasses, touchTargetClasses } from './Button'
export { Card, cardClasses, panelClasses, raisedClasses } from './Card'
export { menuClasses, menuItemClasses, MENU_GROUP_CLASSES, MENU_HEADING_CLASSES } from './Menu'
export { CATEGORY_HUES, Chip, chipClasses, chipHue, statusHue, tagClasses, type ChipHue } from './Chip'
export { cx, recipe } from './cx'
export { EmptyState } from './EmptyState'
export { ProblemPage, type ProblemKind } from './ProblemPage'
export { Dropdown, pickList } from './Dropdown'
export { Field, inputClasses, labelClasses, PasswordInput, SearchInput, Select, TextArea, TextInput } from './Field'
export { FINISH_KEYS, installFinishKeys } from './finish-hint'
export { useStarredFirst } from './record-list/stars'
export { SendHint } from './ConversationParts'
export { Notice } from './Notice'
export { Skeleton } from './Skeleton'
export { StarButton } from './StarButton'
export { RecordStar, STARS_TOPIC } from './RecordStar'
export { pillClasses, StatusPill, type StatusTone } from './StatusPill'
export { TOAST_MS, ToastProvider, useToast } from './Toast'
export { csvText, type CsvCells } from './csv'
export { saveFile } from './save-file'
export { DataCards, DataList, NARROW_QUERY, type DataColumn } from './DataList'
export { achievementTone, Headline } from './Headline'
export { TabBar, type TabBarItem } from './TabBar'
export { useMediaQuery } from './useMediaQuery'

export * from './icons'
export * from './format'
export * from '../hierarchy'
export { Breadcrumbs } from './Breadcrumbs'
export { PageHeader } from './PageHeader'
export { FilterChip } from './FilterChip'
export { ContentTabs } from './ContentTabs'
export { SearchableList } from './SearchableList'
export { Files, filesPath } from './Files'
export { Segmented } from './Segmented'
export { ViewToggle, type ViewMode } from './ViewToggle'
export { PANE_RIGHT_MIN_WIDTH, PanePlace, resolvePanePlace, SplitWithPane, type PanePlaceValue, type ResolvedPanePlace } from './PanePlace'
export { KindTag, LinkActions, LinkChip, nameAndCode, smallActionClasses } from './LinkChip'
export { RecordLink, RecordPagesProvider, canOpenTable, forgetOpens, pageOffered, thisPageIsTheAdmin, useCanOpen, useRecordHref, type RecordPageFor } from './RecordLink'
export { OpenInFeatherbase } from './OpenInFeatherbase'
export { ActingBy, PersonLabel, RowPersonLabel } from './PersonLabel'
export { LinkedPerson, PersonById, namesAPerson, useNamedPerson } from './people'
export { Assignments, assignmentsPath } from './Assignments'
export { CountChip, GroupChip, NoneFold } from './GroupChip'
export { Hint, PeekCard } from './PeekCard'
export { GlossaryHelp, type GlossaryTerm, type GlossaryWay } from './GlossaryHelp'
export { FieldGrid, type FieldGridField, type FieldGridGroup } from './FieldGrid'
export { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog'
export { Dialog, type DialogProps } from './Dialog'
export { OPEN_WINDOW, pressedIn, questionIsOpen } from './open-window'
export { LeaveWarning, UnsavedDialog } from './LeaveWarning'
export { ChangedElsewhere, SaveNotice, useChangedElsewhere, useRecordForm, type RecordForm } from './RecordForm'
export { SaveState } from './SaveState'
export { DrillPane, PaneSection } from './DrillPane'
export { PathBar, RecentPaths, type PathStep } from './PathBar'
export { TreeOutline, type TreeNode } from './TreeOutline'
export { AreaPicker, type AreaAxis, type AreaLevel, type AreaRow, type PickedArea } from './AreaPicker'
export { ShareButton, SharedWithYou, sharesPath, type ShareWords } from './Share'
export { AREA_COLUMN_ROWS, areaAxes, areaFilters, areaLevels, areaLoader, type AreaFilter, type AreaRead, type AreaRows, type DeclaredArea, type DeclaredAreaLevel } from './declared-areas'
export { PersonPicker, RecordPicker, type FoundRecord, type RecordPickerProps } from './RecordPicker'
export { AttachControl } from './AttachControl'
export { ColumnControl, ColumnField, type ColumnControlProps } from './ColumnField'
// #1988: what draws each type of column, and how a page lays its own control over the kit's
export { columnControls } from './column-controls'
export type { ColumnCellProps, ControlRegistry, ControlSet, EditControlProps, FilterBoxProps, FilterCondition, FormAround, KitColumn, ReadOnlyControlProps } from './control-registry'
export { pickerFor } from './pickers'
export { Sentence, sentenceText, type SentencePart } from './Sentence'
export { Comments, COMMENTS_TOPIC, activityPath, useRecordChanged, type RecordActivity } from './Comments'
export { AgentMark, WrittenVia } from './AgentMark'
export { commentAnchor } from './ConversationEntry'
export { forgetUnsentWords } from './unsent-words'
export { QuestionsAndNotes, WAITING_QUESTIONS_PATH, questionsAndNotesPath } from './QuestionsAndNotes'
export { besideWords, type ChangeFormat, type ChangeWords, type RecordVersion } from './ConversationChanges'
export { Grid, PendingBar, gridKey, type GridColumn, type GridRow, type GridStep } from './Grid'
export { Board, boardChoices, boardMetaPath, type BoardChoice } from './Board'
export { Calendar } from './Calendar'
export { Timeline } from './Timeline'
export { LinkLine, LinkSection, TickMark, ToneChip, type ChipTone } from './LinkLine'
export { FindingCard, type FindingTone } from './FindingCard'
export { RecordRetirement, RetiredBadge, RetiredNotice, RetireDialog, recordPath, tableRecordsPath, useReactivate, type RetiredRecord } from './Retirement'
// Still changing: the table look, with the list view redesign (#1623).
export { cellClasses, columnAlignClasses, columnJustifyClasses, deltaClasses, fmtColumn, headCellClasses, isNumberKind, kindOfColumnType, kindOfValues, RowDensityContext, TABLE_CLASSES, useRowDensity, type ColumnKind, type RowDensity } from './TableLook'
export { TOP_LAYER_COVER, placeCard, useTopLayer, useTopLayerCover, type TopLayerPlace } from './TopLayer'
export { PartsBar, partsText, type Part } from './PartsBar'
export { CHARTS_TOPIC, Chart, Dashboard, NumberCard, type ChartSpec, type NumberSpec } from './Dashboard'
export { SavedReport } from './SavedReport'
// The two kinds of report SavedReport shows, for the Admin's screens, which add the tools that build one
export { SummaryReport, summaryChart, summaryShape, type SummaryChoice, type SummaryReportProps, type SummaryShape } from './SummaryReport'
export { ScriptReport, type ScriptReportProps } from './ScriptReport'
export { ChipButton, ChoiceChip } from './ChipButton'
export { RoundTick } from './RoundTick'
export { LookOnly, Writes, WRITE_ATTRIBUTE, actAs, forgetViewing, isWriteControl, isWriteField, loadViewing, useViewing, viewingOf, type Viewing } from './LookOnly'
// Still changing: the filter bar, with the list view redesign (#1623).
export { FilterBar, choiceWords, choicesIn, filterRows, useFilterBar, withChoice, withChoices, type FilterBarState, type FilterChoices, type FilterDropdown, type FilterLevel, type FilterOption, type FilterResult } from './FilterBar'
// #1665: the list of a Table, the same in the Admin and on any app's page
export { NO_COLUMN_TYPES, ROW_ID_COLUMN, dataColumns, defaultColumnNames, isLinkTable, isPickColumn, isShown, isTickColumn, linkRowsTable, listDefaultsWith, listDiffers, listFields, listLeader, listOrder, readableLinks, tableLabel, switchColumn, titleListColumn, viewColumns, withReadableColumns, type ColumnArrangement, type ListColumn, type ListColumnDef, type ListSort, type ListTableMeta } from './list-columns'
export { cellText, formatCurrency, formatDate, formatDateTime, formatNumber, formatValue, type DisplaySettings } from './display-values'
export { ListSearch, StandardFilters, hasFieldBoxes, heldByBoxes, searchColumn, type LinkFilterBox } from './ListFilterBoxes'
export { ListPager, pageRange } from './ListPager'
export { MoreColumnsHint, OneLine, useMoreToTheRight } from './OneLine'
export { NAME_CLIP, SortHeading, nextSort } from './ListHeading'
export { metaPath } from './platform-reads'
export { useScriptFillGuard } from './script-fill'
export { TableForm, type TableFormProps } from './TableForm'
export { WaitsNote, emptiedWith, waitsFor } from './needs-column'
export { TableList, type TableListShape } from './TableList'
export { TableImport } from './import/TableImport'
export { BulkBar, SelectAllRows, SelectRow, useRowSelection } from './BulkBar'
export { failureMessage } from './refusal'
export { isArchived, isRowsReadOnly, isSourceReadOnly, isSystemWritten } from './rows-read-only'
export { Indicator, indicatorHue, isSourceColumn } from './Indicator'
export { AddFilterRow, FilterChips, FilterWords, filterValueLabel, type FilterWording } from './ListFilterChips'

// How a kit component reads and writes the platform's data, in the Admin and on any app's page (#1653)
export { Tags, rowCapabilitiesPath, tagsPath } from './Tags'
export { NameAndTags, tagClick, usePresentTags } from './RowTags'
export { RecordPdf, recordPdfPath } from './RecordPdf'
export { PlatformProvider, PlatformRefusal, appVersionsOfThisPage, forgetPlatformReads, onPlatformChange, pageCalls, pageClient, platformCallsForThisPage, platformCallsOf, platformChanged, signPageCallsAs, usePlatform, usePlatformChange, usePlatformLive, usePlatformRead, type PageSignIn, type PlatformCalls, type PlatformFile, type PlatformLive, type PlatformUpload } from './platform'

// The shared sidebar
export { mergeSidebarSections, readSidebarRows, setSidebarRows, useSidebarRows, type SidebarChildItem, type SidebarIcon, type SidebarItem, type SidebarRows, type SidebarSection } from './sidebar'

// A choice the page remembers for the person, on every device (#1800)
export { useSavedChoice, type SavedChoiceOptions } from './saved-choice'

// The theme
export { APP_ACCENT_ATTRIBUTE, APP_THEME_ATTRIBUTE, THEME_CHANGE_EVENT, THEMES, followBarTheme, followDevice, paintOnto, paintTheme, paintedChoice, type Theme } from './theme'
// #1665: Linked to… chains and Quick Filter's lists, read and built as the Admin's list does.
export {
  chainDepth, chainFilter, chainTables, chainText, choiceCountQuery, fitsDepth, linkDepth, linkFilter, linkKey, linkOptions, parseChain,
  stepFilters, type Backlink, type ChainStep, type Filter, type Link, type LinkOption,
} from './linked-filters'
export {
  MAX_NARROW_LISTS, QUICK_FILTER, narrowLists, pickFilter, readPick, setPick, splitPicks, togglePick,
  type MetaOf, type NarrowList, type NarrowStep, type Picked,
} from './narrow'
export { NarrowPanel, NarrowPickWords, useNarrowLists } from './NarrowPanel'
export { LinkedFilterBuilder, LinkedFilterWords, useChainCountTip, useLinkOptions } from './LinkedFilter'
export { filterRowName, groupOrder, rowNameText, shownCode, type RowName } from './row-names'
// #1676: a record's linked records, and the rules they are named by
export { LinkedRecords, LinkedRowLine, NothingPointsAt, type GroupExtras, type OpenLinked } from './LinkedRecords'
export { GROUP_ROWS, backlinkGroups, farSideCode, farSides, forwardLinks, groupFacts, groupKey, groupRowFields, linksOnly, type BacklinkGroup, type Connection, type FarSide, type ForwardLink, type RecordRef } from './linked-rows'
export { useFitToWindow } from './fit-to-window'
export { ActionDisclosure } from './ActionDisclosure'
export { ColumnChooser } from './ColumnChooser'
export { ListTotal, isDurationColumn, summableColumn } from './ListTotal'
export { QuickFilterBeside, useQuickFilter, type QuickFilterParts } from './QuickFilter'
export { ViewsMenu } from './ViewsMenu'
export { ResetViewItem, SAVED_VIEWS_TOPIC, SaveViewItem, SavedViewsBar } from './SavedViews'
// #1819: one list for every Table: as a table, a board or cards, with the open record beside it.
// #2034: the two parts that exist for prototypes alone.
export { NotInKit, PROTOTYPE_STATES, PrototypeFrame, usePrototypeRows, usePrototypeState, type PrototypeState } from './Prototype'
export { RecordList } from './record-list/RecordList'
export { groupedBy, noGroups } from './record-list/groupings'
export { AddBox, type AddBoxProps, type AddEntry, type AddMark, type AddMatch } from './record-list/AddBox'
// The panel a list draws for its open record, for a page whose rows are not the record itself: one row for each store a
// subcategory is missing from, say, opens the subcategory.
export { RecordPanel } from './record-list/RecordPanel'
// The next three lines are the list's own insides, here only for the two apps it was taken from, whose pages are drawn
// with them. They may change with the list: a new page uses the kit's own controls.
export { ChangeSaid, changeRows, useChanges, type DoneChange } from './record-list/changes'
export { ChoiceMenu, PersonMenu, PickMenu, anchorOf, type PickOption } from './record-list/PickMenu'
export { ChangeButton, IconButton, Named, smallButtonClasses, useListKeys } from './record-list/parts'
// What a page gives the list, and what it is told.
export type { Anchor, ListAt, ListHeader, ListPlace, ListRoom, PickedRows, PlainRow, RecordAt, RecordColumn, RecordGroup, RecordGrouping, RecordListPieces, RecordRow, TablePieces } from './record-list/types'
