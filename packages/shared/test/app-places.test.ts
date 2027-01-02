import { expect, test } from 'vitest'
import { appOfPlace, appOfTable } from '../src'

test.each([
  ['a record of an app, opened in the app', 'row:errands.errand/ERR-1', '/errands/?record=1', 'errands'],
  ['a record of an app, opened in the Admin', 'row:errands.errand/ERR-1', '/featherbase/admin/table/errands.errand/row/ERR-1', 'errands'],
  ['its list in the Admin, filtered', 'list:errands.errand/board?[["stage","=","x.y"]]', '/featherbase/admin/table/errands.errand', 'errands'],
  ['a page of an app', 'page:/errands/|All Errands', '/errands/?view=all', 'errands'],
  ["a record of the platform's own whose name has a dot", 'row:Person/a.rao@example.test', '/featherbase/admin/table/person/row/x', 'featherbase'],
  ['a person opened inside an app', 'row:Person/psn_1', '/errands/#person', 'errands'],
])('%s', (_, key, path, app) => expect(appOfPlace({ key, path })).toBe(app))

test("a Table made in Featherbase is Featherbase's", () => expect(['Errand', 'errands.errand'].map(appOfTable)).toEqual(['featherbase', 'errands']))
