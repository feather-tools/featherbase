// @featherbase/ui-kit (ADR 0030 §4): the screen building blocks a package's own screen may borrow.
//
// Only what is named here is a promise. A package's page gets these at run time, from the platform
// (the import map the server writes into its index.html), so a fix reaches every package at the
// next deploy. Everything else in this folder is the platform's own (`./internal`), free to change.
//
// The set grows only on purpose. Changing or removing a name here is a breaking change, made in
// three steps: add the new name beside the old one and mark the old one deprecated; move every
// package in the client repositories; then remove the old name. `featherbase validate` refuses an
// import of a name this file does not list (apps/server/src/package-imports.ts reads it).

// Controls and blocks
export { Button } from './Button'
export { TextInput, Select, SearchInput, Field } from './Field'
export { Card } from './Card'
export { PageHeader } from './PageHeader'
export { Notice } from './Notice'
export { EmptyState } from './EmptyState'
export { DataList, type DataColumn } from './DataList'
export { RecordLink, RecordPagesProvider, type RecordPageFor } from './RecordLink'
export { StatusPill, type StatusTone } from './StatusPill'
export { Chip, type ChipHue } from './Chip'
export { Segmented } from './Segmented'
export { Hint } from './PeekCard'

// Toasts
export { ToastProvider, useToast, TOAST_MS } from './Toast'

// Format helpers
export { countedLabel, fmtAgo, fmtAsStored, fmtClockTime, fmtCount, fmtCurrency, fmtDate, fmtDateTime, fmtDay, fmtDuration, fmtExact, fmtINR, fmtInstant, fmtMonthYear, fmtNumber, fmtPct, fmtShowing, fmtTimelineDay, timelineDayKey } from './format'

// The shared sidebar
export { mergeSidebarSections, readSidebarRows, setSidebarRows, useSidebarRows, type SidebarChildItem, type SidebarIcon, type SidebarItem, type SidebarRows, type SidebarSection } from './sidebar'

// The theme
export { APP_ACCENT_ATTRIBUTE, APP_THEME_ATTRIBUTE, THEME_CHANGE_EVENT, THEMES, followBarTheme, followDevice, paintOnto, paintTheme, paintedChoice, type Theme } from './theme'
