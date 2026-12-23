// @featherbase/sdk (ADR 0030 §4): everything an app uses from the platform besides the screen
// building blocks (@featherbase/ui-kit). An app's page gets it at run time from the platform, through the
// import map the server writes into its index.html; its tests and typechecks use the types-only output.
//
// Every name is listed. An app needing something else asks for it here; it never reaches into
// `shared` or `apps/server`. `featherbase validate` refuses an import of a name this file does not
// list, and changing a listed name is a breaking change (ADR 0030 §4, "Settled with it", 6).

// The API client: the app's reads, actions and Tables, at the version its page was built at.
export { ApiError, VIEWING_AS_ATTRIBUTE, VIEWING_ONLY, appClient, myPlaces, runningApp, startViewAs, viewAsOffer, viewingAs, type AppClient, type AppTable, type RowFilter, type RowPeople } from './app-client'

// How an app's page opens: sign in again, no access, nothing loaded, or the screen.
export { AppStart } from './AppStart'

// Addresses of the platform's pages for a Table, a row and an app.
export { appHref, rowHref, tableHref } from 'shared'

// The shape of an action's preview, as the platform checks it.
export { actionPreviewSchema, type ActionPreview } from 'shared'

// The platform's rule for which rows a person's places reach, as it runs on every
// read: an app's tests check their scope provider against it.
export { rowWithinPlaces, type ScopePlace } from 'shared'

// #1555: the platform's reports helper and its engines, for an app's tests that call a read
// without the platform: the same code the platform binds to a reader's places.
export { REPORT_ENGINES, REPORT_OPEN_TIMEOUT_MS, reportsFor } from 'shared'

// The server module's contract: what the platform hands a read, an action, a
// job and a scope provider. The contract is structural, so these are optional:
// an app that declares its own narrower types still loads.
export type {
  ActionRow,
  AppScopeFacts,
  AppScopeProvider,
  AppScopeProviderContext,
  ResolvedAppScope,
  RuntimeActionContext,
  RuntimeActionHandler,
  RuntimeJobContext,
  RuntimeJobHandler,
  RuntimeReadContext,
  RuntimeReadHandler,
} from 'shared'

// What a page reads and saves with: the same in a page saved at run time and in an app's page (ADR 0034).
export { RowButton, createRow, readFrom, runAction, saveRow, useMe, usePageParam, useRow, useRows, useRowsChanged, type PageRow, type RowCondition, type RowsAsked } from './page'
