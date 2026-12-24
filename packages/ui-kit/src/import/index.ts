// #1667: the parts of an import, the same in the Admin's wizard and in TableImport on any app's page. An app places
// TableImport (the kit's index); these are the platform's own, so they have their own entry.
export { AppendWarning, CONFIRM_UPDATES_OVER, CheckResult, ConfirmUpdates, confirmsCount, rowCount } from './CheckAndConfirm'
export { ColumnMatching, MatchKey, mappedColumns, type ColumnChoice, type MappableColumn } from './ColumnMatching'
export { FileDrop } from './FileDrop'
export { ImportHistory, RevertControl, type ImportRun } from './ImportHistory'
export { analyzeImportKeys, askBeforeAdding, fingerprintOf, importFinished, importStarted, noteStoppedImport, sendImportRun, unansweredRun, type WhyAsk, type ImportFailure, type ImportKeyCandidate, type ImportUpsertArgs } from './import-run'
export { countDataRows, excelRow, isBlankRow, isImportableFile, parseWorkbook, type ParsedSheet, type SheetVisibility } from './parse-file'
export { ImportPreviewFacts, type ImportFacts } from './PreviewFacts'
export { SheetPreview, previewCell } from './SheetPreview'
