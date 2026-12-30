// #1806 (ADR 0036): an app's own actions and reads over /mcp. An app's screen changes its data through its
// actions, and its validators rightly refuse the same change made as a plain row save, so an agent needs the
// actions themselves. Three generic tools, as the row tools are: the app and the action are arguments. Each call
// is the API's own route with the caller's token (ADR 0021), so the app's roles, its own rules, the person's
// Data Scope, the idempotency key and the mark in history apply as they do on the app's screen.
import * as z from 'zod'
import { ALTERS, READS, type Api, type Json, type RegisterTool } from './mcp-common'

type Operation = { name: string; description: string | null; input?: Record<string, string>; destructive?: true }
type Offered = { apps: (Json & { app: string; actions: Operation[]; reads: Operation[] })[] }

const appArg = z.string().min(1).describe('The app\'s name, as list_app_actions gives it')
const payloadArg = z.record(z.string(), z.unknown()).describe('What the action or read takes: the fields list_app_actions names under its input')
const operationPath = (kind: 'actions' | 'reads', app: string, name: string) => `/api/app_${kind}/${encodeURIComponent(app)}/${encodeURIComponent(name)}`

export function registerAppTools(tool: RegisterTool, api: Api) {
  tool('list_app_actions',
    'What the apps you can use let you do: for each app its actions (they change data) and its reads, each with what its app says it does '
    + 'and the payload fields it takes. An app\'s own records often change only through its actions: where update_row is refused and points to the app, look here. '
    + '"destructive" marks an action that removes something: ask your person before running one. '
    + 'An action with description null is one its app has not described: it still runs, and a wrong payload is refused in the app\'s own words. '
    + 'Whether an action is allowed on one record now is the app\'s to say when it runs.',
    { app: appArg.optional().describe('Only this app') }, READS,
    async ({ app }) => {
      const { apps } = (await api('GET', '/api/app_operations')) as Offered
      return { apps: app ? apps.filter((offered) => offered.app === app) : apps }
    })

  tool('run_app_read',
    'Ask an app for something it shows on its own screen (one of its reads, from list_app_actions). It changes nothing, and answers only with what you may see.',
    { app: appArg, read: z.string().min(1).describe('The read\'s name'), payload: payloadArg.optional() }, READS,
    ({ app, read, payload }) => api('POST', operationPath('reads', app, read), { payload: payload ?? {} }))

  tool('run_app_action',
    'Do something through an app, as on its own screen (one of its actions, from list_app_actions). The app\'s own rules decide, and a refusal says why in its words. '
    + 'idempotency_key names this one call: choose a new one for each thing you do, and send the same one again if you never heard the answer, '
    + 'so the work is not done twice. The same key with a different payload is refused. '
    + 'Where the action takes the record\'s updated_at, pass it as you last read it. Ask your person before an action marked destructive.',
    {
      app: appArg,
      action: z.string().min(1).describe('The action\'s name'),
      payload: payloadArg,
      idempotency_key: z.string().min(1).max(200).describe('Your own name for this one call, e.g. a random id. The same key again repeats nothing and returns the first answer'),
    }, ALTERS,
    ({ app, action, payload, idempotency_key }) => api('POST', operationPath('actions', app, action), { idempotencyKey: idempotency_key, payload }))
}
