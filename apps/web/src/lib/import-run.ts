// The kit's import run (#1667), through the Admin's client.
import { analyzeImportKeys as analyze, askBeforeAdding as ask, sendImportRun as send } from '@featherbase/ui-kit/import'
import { api } from './api'

export type { ImportFailure, ImportUpsertArgs } from '@featherbase/ui-kit/import'
export const analyzeImportKeys = (opts: Parameters<typeof analyze>[1]) => analyze(api, opts)
export const askBeforeAdding = (opts: Parameters<typeof ask>[1]) => ask(api, opts)
export const sendImportRun = (opts: Parameters<typeof send>[1]) => send(api, opts)
