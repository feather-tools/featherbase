// #1982: who may call a route is said where the route is registered (src/declared-access.ts), so a route that
// forgets its check cannot go unnoticed. Until every route has moved to the declared form, this guard holds the
// line, in the style of apps/web/test/record-links-guard.test.ts: the lists and counts below may only shrink.
//
//   - A new route declares its access: `app.get(path, access.signedIn, handler)`, or `access.systemManager`, or
//     `access.public('why it is open')`. It is never added to a list here.
//   - Moving a route to the declared form takes it off its list, in the same commit.
//   - Replacing a hand-placed `assertSystemManager(` with a declaration lowers the file's count, in the same commit.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe } from 'vitest'
import { expect, test } from './pg-test'
import { sandboxRequest } from './pg-test-shared'
import { expectRefused } from './fixtures'
import { ADMIN_DUTIES } from '../src/admin-duties'
import { entryPoints, type EntryPoint } from '../src/declared-access'
import { app } from '../src/index'

/** Not moved yet, and answering without the platform's session check: registered ahead of the `/api/*` session
 *  middleware, or outside `/api/`. Each decides for itself who it answers (a key, a signed link, its own token, a
 *  rate limit, or nothing to protect). On 1-Jan-2027. */
const OPEN_NOT_DECLARED = [
  'GET /api/ping',
  'GET /api/brand',
  'POST /api/login',
  'POST /api/login/delegated',
  'GET /api/first_sign_in',
  'POST /api/first_sign_in/staff',
  'GET /api/first_sign_in/people',
  'GET /api/first_sign_in/companies',
  'POST /api/first_sign_in/not_staff',
  'POST /api/signup',
  'POST /api/accounts',
  'POST /api/accounts/switch',
  'POST /api/accounts/sign_out',
  'POST /api/accounts/sign_out_all',
  'POST /api/accounts/remove',
  'POST /api/logout',
  'POST /api/reset_password_request',
  'POST /api/reset_password',
  'POST /api/password_invite/check',
  'POST /api/password_invite/accept',
  'GET /files/:stored',
  'GET /private/files/:stored',
  'GET /api/oauth/google/login',
  'GET /api/oauth/microsoft/login',
  'GET /api/oauth/mock/consent',
  'GET /api/oauth/mock/approve',
  'GET /api/oauth/mock/microsoft/consent',
  'GET /api/oauth/mock/microsoft/approve',
  'GET /api/oauth/google/callback',
  'GET /api/oauth/microsoft/callback',
  'POST /api/oauth/session',
  'GET /api/handoff/start',
  'GET /api/handoff/bind',
  'GET /preview',
  'POST /deliver/app',
  'GET /.well-known/oauth-protected-resource',
  'GET /.well-known/oauth-protected-resource/mcp',
  'GET /.well-known/oauth-authorization-server',
  'POST /api/agent-auth/register',
  'POST /api/agent-auth/token',
  'POST /mcp',
  'GET /mcp',
  'DELETE /mcp',
  'GET /privacy',
  'GET /privacy/',
  'GET /featherbase/page-frame',
  'GET /featherbase/modules/:version/*',
]

/** Not moved yet, behind the session check: anyone signed in reaches the handler, and whatever more it asks is
 *  placed by hand inside it. On 1-Jan-2027. */
const SIGNED_IN_NOT_DECLARED = [
  'GET /api/view_as',
  'GET /api/view_as/people',
  'POST /api/view_as/start',
  'GET /api/view_as/sessions',
  'GET /api/view_as/sessions/:id',
  'POST /api/view_as/sessions/:id/undo',
  'POST /api/view_as/exit',
  'GET /api/whoami',
  'GET /api/whoami/account',
  'POST /api/open_admin',
  'POST /api/copy_load',
  'POST /api/events',
  'POST /api/request_trail',
  'POST /api/app_views',
  'GET /api/events/summary',
  'GET /api/saved_views',
  'GET /api/saved_views/sidebar',
  'POST /api/saved_views',
  'POST /api/saved_views/:name/share',
  'DELETE /api/saved_views/:name',
  'GET /api/routine_suggestion',
  'GET /api/activity_feed',
  'POST /api/row_titles',
  'POST /api/set_theme',
  'POST /api/set_language',
  'GET /api/translations/:lang',
  'GET /api/settings',
  'POST /api/set_password',
  'GET /api/instance-settings/managed/:table/:name',
  'POST /api/setup/system-managers',
  'POST /api/acting_marks',
  'POST /api/row_people',
  'GET /api/my_details',
  'POST /api/my_details/corrections',
  'POST /api/access_request',
  'GET /api/access_request/:id',
  'POST /api/access_request/:id/:decision',
  'GET /api/people/:id/standing',
  'POST /api/people/names',
  'POST /api/people/labels',
  'POST /api/people/actor_names',
  'GET /api/table_members/:table',
  'GET /api/people/pick',
  'GET /api/people/:id/identifiers',
  'POST /api/people/:id/identifiers',
  'PATCH /api/identifiers/:id',
  'DELETE /api/identifiers/:id',
  'GET /api/identifiers',
  'GET /api/me/sign_in_methods',
  'DELETE /api/me/identities/:identityId',
  'DELETE /api/me/password',
  'GET /api/oauth/google/link',
  'GET /api/oauth/microsoft/link',
  'POST /api/access_tokens',
  'GET /api/access_explanation/:person',
  'GET /api/access_tokens/reach',
  'GET /api/access_tokens',
  'PATCH /api/access_tokens/:id',
  'DELETE /api/access_tokens/:id',
  'GET /api/address_status',
  'POST /api/conversation/:table/:name/follow',
  'GET /api/conversation/:table/:name/people',
  'POST /api/questions/:id/pass_on',
  'POST /api/questions/:id/close',
  'POST /api/comments/:id/ticket',
  'GET /api/questions_and_notes',
  'GET /api/questions_and_notes/waiting',
  'GET /api/agent-auth/request',
  'POST /api/agent-auth/decision',
  'GET /api/agent-connections',
  'DELETE /api/agent-connections/:id',
  'GET /api/table_def/:name/rules',
  'GET /api/import/batches',
  'GET /api/import/batches/:id',
  'POST /api/import/batches/:id/delete_tables',
  'GET /api/pages',
  'GET /api/pages/:name',
  'POST /api/pages/:name/problem',
  'GET /api/stars',
  'PUT /api/stars',
  'DELETE /api/stars/:table/:row_id',
  'POST /api/stars/move',
  'POST /api/stars/clear_finished',
  'GET /api/app_choices/:app',
  'PUT /api/app_choices/:app/:name',
  'GET /api/shares/:table/:row_id',
  'POST /api/shares',
  'PATCH /api/shares/:id',
  'DELETE /api/shares/:id',
  'GET /api/number',
  'GET /api/chart',
  'GET /api/assignments/:table/:name',
  'GET /api/files/:table/:row',
  'POST /api/save_row',
  'GET /api/print/:table/:name',
  'POST /api/access_log',
  'POST /api/upload_file',
  'GET /api/signed_url',
  'POST /api/dashboard/count',
  'POST /api/dashboard/chart',
  'POST /api/pin_chart_to_dashboard',
  'GET /api/app_catalog',
  'GET /api/app_bar/:app',
  'GET /api/my_places',
  'GET /api/runtime_app_versions',
  'GET /api/app_operations',
  'POST /api/app_actions/:app/:action',
  'POST /api/app_reads/:app/:read',
  'GET /api/worked-out/:table/:row',
  'GET /api/why/:table/:row',
  'GET /api/why/:table/:row/explain',
  'POST /api/records/:table/describe',
  'GET /api/records/:table/preview/:action',
  'GET /api/app_reads/:app/:read/access',
  'GET /api/glossary',
  'POST /api/glossary/take_app_wording',
  'GET /api/script_report/:name',
  'POST /api/run_script_report',
  'POST /api/server_script/:method',
  'GET /api/workflow/:table/:name',
  'GET /api/user_settings/:table',
  'PUT /api/user_settings/:table',
  'POST /api/user_settings/:table/reset',
  'GET /api/table_view_default/:table',
  'PUT /api/table_view_default/:table',
  'POST /api/table_view_default/:table/undo',
  'GET /api/activity/:table/:name',
  'POST /api/assign',
  'GET /api/tags/:table/:name',
  'GET /api/tags/:table',
  'POST /api/tags',
  'DELETE /api/tags/:table/:name/:tag',
  'GET /api/search',
  'GET /api/table_counts',
  'GET /api/command_destinations',
  'GET /api/home_pages',
  'GET /api/navigable_tables',
  'GET /api/unread_count',
  'GET /api/table/:table',
  'POST /api/table/:table',
  'GET /api/table/:table/:name',
  'POST /api/table/:table/:name',
  'PATCH /api/table/:table/:name',
  'DELETE /api/table/:table/:name',
]

/** Only a System Manager may call these (`access.systemManager`). A route joins when it moves to the declared form.
 *  One leaves only on purpose: opening a route to more people is a decision, made here in the same commit. */
const FOR_SYSTEM_MANAGERS = [
  'DELETE /api/identities/:identityId',
  'DELETE /api/table_def/:name',
  'GET /api/app_catalog/closed',
  'GET /api/app_rights/app/:app',
  'GET /api/app_rights/apps',
  'GET /api/app_rights/person/:person',
  'GET /api/apps',
  'GET /api/export_customizations/:table',
  'GET /api/identifier_systems/:key/defaults',
  'GET /api/instance-settings/export',
  'GET /api/leaver_sign_in/status',
  'GET /api/people/:id/identities',
  'GET /api/people/:id/scope',
  'GET /api/people/waiting_for_access/count',
  'GET /api/permissions/:table',
  'GET /api/service_accounts',
  'PATCH /api/identities/:identityId',
  'PATCH /api/service_accounts/:id',
  'POST /api/activate_app_upgrade',
  'POST /api/app_rights/allow',
  'POST /api/app_rights/change_level',
  'POST /api/app_rights/disallow',
  'POST /api/app_rights/give',
  'POST /api/app_rights/reset_level',
  'POST /api/app_rights/take',
  'POST /api/apps/prepare-install',
  'POST /api/enqueue_job',
  'POST /api/identities/:id/resend_invitation',
  'POST /api/import_customizations',
  'POST /api/install_app',
  'POST /api/instance-settings/apply',
  'POST /api/instance-settings/variables',
  'POST /api/leaver_sign_in/refresh',
  'POST /api/people/:id/identities',
  'POST /api/people/:id/password_invite',
  'POST /api/permissions/:table',
  'POST /api/preview_app_removal',
  'POST /api/preview_app_upgrade',
  'POST /api/queue_email',
  'POST /api/reapply_custom_fields',
  'POST /api/remove_app',
  'POST /api/run_auto_email_report',
  'POST /api/send_test_email',
  'POST /api/service_accounts',
  'POST /api/service_accounts/:id/roles',
  'POST /api/set_app_enabled',
  'POST /api/table_def',
  'POST /api/table_def/:name/archive',
  'POST /api/table_def/:name/rename',
  'POST /api/table_def/:name/rename_column',
  'POST /api/table_def/:name/unarchive',
  'POST /api/uninstall_app',
  'POST /api/upgrade_app',
  'PUT /api/table_def/:name',
  'PUT /api/table_def/:name/id_pattern',
]

/** #1772: a System Manager, or whoever holds the Admin's job that names the route (`access.adminDuty`). A route
 *  joins only on purpose, as one leaves the list above. */
const FOR_ADMIN_DUTIES: Record<string, string> = {
  'GET /api/instance-health': 'Watch Health And Jobs',
  'GET /api/motherduck_accounts/:id/check': 'Link MotherDuck Accounts',
  'GET /api/motherduck_accounts/linking': 'Link MotherDuck Accounts',
  'POST /api/motherduck_accounts/:id/decide': 'Link MotherDuck Accounts',
  'POST /api/motherduck_accounts/sync': 'Link MotherDuck Accounts',
  'POST /api/retry_job': 'Watch Health And Jobs',
}

/** `assertSystemManager(` placed by hand, per file under src/, on 1-Jan-2027. The declared form's own call
 *  (declared-access.ts) is the one that stays. */
const HAND_PLACED: Record<string, number> = {
  'access-decisions.ts': 4,
  'actions/copy-refresh-actions.ts': 1,
  'actions/master-sync-actions.ts': 1,
  'actions/motherduck-actions.ts': 9,
  'actions/source-actions.ts': 3,
  'app-rights-routes.ts': 1, // why: only when the person asked about is someone else
  'controllers/data-source.ts': 2,
  'controllers/scheduled-job.ts': 2,
  'copy-refresh.ts': 1,
  'document.ts': 1,
  'import-batches.ts': 1,
  'index.ts': 1, // set_password: only when the password is someone else's
  'master-sync.ts': 2,
  'people-routes.ts': 4, // access tokens: only when the token is someone else's
  'purge.ts': 3,
  'runtime-actions.ts': 1,
  'table-view-defaults.ts': 2,
}

const routes = entryPoints(app)
const named = (entries: EntryPoint[]) => entries.map((entry) => entry.route).sort()
/** The route as a caller would ask for it: every named part of the path filled in. */
const asked = (entry: EntryPoint) => entry.path.replace(/:[A-Za-z_]+/g, 'x').replace(/\*$/, 'x')

describe('every way in says who may call it', () => {
  test('a route declares its access, or is one not moved yet', () => {
    const undeclared = named(routes.filter((entry) => !entry.access))
    expect(undeclared, 'a new route declares its access (src/declared-access.ts); a route that now does leaves its list')
      .toEqual([...OPEN_NOT_DECLARED, ...SIGNED_IN_NOT_DECLARED].sort())
  })

  test('only a route that is public on purpose answers a caller with no session', async () => {
    const open = new Set(OPEN_NOT_DECLARED)
    const answered: string[] = []
    for (const entry of routes) {
      if (entry.access?.who === 'public' || open.has(entry.route)) continue
      const res = await sandboxRequest(asked(entry), { method: entry.method })
      if (res.status !== 401) answered.push(`${entry.route} answered ${res.status}`)
    }
    expect(answered, 'a route that needs no session says so: access.public(why)').toEqual([])
  }, 60_000)

  test('a route for System Managers refuses everyone else before its handler runs', async ({ createUser }) => {
    const forManagers = routes.filter((entry) => entry.access?.who === 'system-manager')
    expect(named(forManagers), 'a route that stops being for System Managers only is taken off the list on purpose').toEqual([...FOR_SYSTEM_MANAGERS].sort())
    const person = await createUser()
    // No body is sent: a handler that ran would answer for the missing body, not with this refusal.
    for (const entry of forManagers)
      await expectRefused(person.fetch(asked(entry), { method: entry.method }), 403, 'Requires the System Manager role')
  })

  test('a route an Admin job opens names that job to everyone without it, before its handler runs', async ({ createUser }) => {
    const forJobs = routes.filter((entry) => entry.access?.who === 'admin-duty')
    expect(named(forJobs)).toEqual(Object.keys(FOR_ADMIN_DUTIES).sort())
    expect(ADMIN_DUTIES.flatMap((duty) => duty.routes.map((route) => [route, duty.name])).sort(), 'every route a job names is declared').toEqual(Object.entries(FOR_ADMIN_DUTIES).sort())
    const person = await createUser()
    for (const entry of forJobs)
      await expectRefused(person.fetch(asked(entry), { method: entry.method }), 403, `This needs the job ${FOR_ADMIN_DUTIES[entry.route]} in the Admin`)
  })

  test('System Manager checks placed by hand only go down', () => {
    const src = join(import.meta.dirname, '../src')
    const found: Record<string, number> = {}
    for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts'))) {
      if (file === 'declared-access.ts') continue
      const placed = readFileSync(join(src, file), 'utf8').match(/(?<!function )\bassertSystemManager\(/g)?.length ?? 0
      if (placed) found[file] = placed
    }
    expect(found, 'declare it where the route is registered (access.systemManager) and lower the count').toEqual(HAND_PLACED)
  })
})
