## 1. Take down the walls only permissions should decide

- [x] 1.1 Roles a package names (approver, opener, sidebar, View as, Act as, load roles) may be any role. Verify `apps/server/test/access-request-decisions.test.ts`, `act-as.test.ts`, `view-as.test.ts`, `app-gate.test.ts`, `read-only-copy.test.ts`, `runtime-packages.test.ts`.
- [x] 1.2 Record pages for any Table; tabs to any page of this site. Verify `apps/server/test/app-catalog-summary.test.ts`, `validate.test.ts`, `packages/shared/test/app-routes.test.ts`.
- [x] 1.3 Platform Tables need no declared permissions; dimension and fact Tables may be any local Table. Verify `apps/server/test/another-apps-tables.test.ts`, `runtime-packages.test.ts`.
- [x] 1.4 Jobs, document jobs, notices and noteRecord on any Table. Verify `apps/server/test/app-jobs.test.ts`, `app-jobs-owned-documents.test.ts`, `app-datasets.test.ts`.
- [x] 1.5 A package's Tables count towards the Admin. Verify `apps/server/test/package-tables-in-admin.test.ts`, `waiting-for-access.test.ts`, `apps/web/test/app-page-bar.test.tsx`, the permissions-and-roles scenarios.

## 2. Rules from other packages

- [x] 2.1 Declared, ordered, named, paused and listed. Verify `apps/server/test/package-rules.test.ts`.

## 3. Defects in kept walls

- [x] 3.1 An adopted plain-named Table refuses while its package is off; uninstall stops at a link. Verify `apps/server/test/table-adoption.test.ts`.
