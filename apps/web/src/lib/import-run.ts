// The kit's import run (#1667), through the Admin's client.
import { analyzeImportKeys as analyze, rowsAlreadyThere as already, sendImportRun as send } from '@featherbase/ui-kit/import'
import { api } from './api'

export type { ImportFailure, ImportUpsertArgs } from '@featherbase/ui-kit/import'
export const analyzeImportKeys = (opts: Parameters<typeof analyze>[1]) => analyze(api, opts)
export const rowsAlreadyThere = (opts: Parameters<typeof already>[1]) => already(api, opts)
export const sendImportRun = (opts: Parameters<typeof send>[1]) => send(api, opts)
