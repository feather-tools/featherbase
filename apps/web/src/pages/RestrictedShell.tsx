import { useEffect } from 'react'
import { Navigate } from '@tanstack/react-router'
import { getSessionUser } from '../lib/api'
import { TopBar } from '../components/TopBar'
import { Card, EmptyState, Skeleton, buttonClasses } from '@featherbase/ui-kit'
import { ADMIN_APP_TITLE, ADMIN_PAGE_DUTY, adminPageTitle, needsDutyMessage } from 'shared'
import { opensAdminPage, useCapabilities } from '../lib/session'
import { useAccessRequest } from '../lib/access-request'

// #410: the shell shows only what the person can use. The server already
// refuses everything else; this is the chrome. `useShellKind` reads the
// capabilities the server computed for this session.
//
//   admin        a System Manager, or anyone holding a Table grant -> the Admin
//                (ADR 0030: an app's Tables count like any other)
//   no-access    no role of use yet                               -> a plain page
//
// #489: every one of them wears the shared top bar; signing out and the
// person's sign-in methods live in its Account menu, nowhere else.

// person-rename: a person's id is opaque (`psn_…`) — never shown as a name.
function personName(): string | null {
  const user = getSessionUser()
  return user?.full_name || user?.email || null
}

export function Waiting({ label, children }: { label?: string; children?: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center bg-canvas p-4">
      {children ?? <Skeleton label={label ?? 'Loading'} className="w-full max-w-sm" />}
    </main>
  )
}

/** Wraps a management-only Admin page: anyone else is sent to the admin home. */
export function ManageOnly({ children }: { children: React.ReactNode }) {
  const caps = useCapabilities()
  if (!caps) return null
  return caps.manage ? <>{children}</> : <Navigate to="/featherbase/admin" replace />
}

/** #1772: wraps an Admin page that a job opens. A System Manager and whoever holds the job see it. Anyone else is
 *  told which job would open it, and is not sent away: the answer to a small need is a small right. */
export function AdminPageByDuty({ slug, children }: { slug: string; children: React.ReactNode }) {
  const caps = useCapabilities()
  if (!caps) return null
  if (opensAdminPage(caps, slug)) return <>{children}</>
  const duty = ADMIN_PAGE_DUTY[slug]
  return (
    <div className="flex justify-center p-6">
      <Card className="w-full max-w-md" data-testid="needs-duty" data-duty={duty.key}>
        <EmptyState title={`You Can't Open ${adminPageTitle(slug) ?? 'This Page'}`} body={needsDutyMessage(duty.name, ADMIN_APP_TITLE)} />
      </Card>
    </div>
  )
}

/** The root sends a person to a page the server serves (an app's address), by a full page load. */
export function GoingToApp({ path }: { path: string }) {
  useEffect(() => { window.location.assign(path) }, [path])
  return (
    <div className="flex min-h-screen flex-col bg-canvas" data-testid="going-to-app" data-path={path}>
      <Waiting label="Opening your app" />
    </div>
  )
}

export function NoAccessPage() {
  const name = personName()
  // #955: opening Featherbase with no access is the request for it.
  const asked = useAccessRequest('featherbase')
  // Nothing until the answer is in: they may have apps open to everyone, and "no access" must never flash.
  if (asked === undefined)
    return (
      <div className="flex min-h-screen flex-col bg-canvas">
        <TopBar forPerson />
        <Waiting />
      </div>
    )
  // The server names `apps` with `apps`.
  if (asked?.state === 'apps')
    return (
      <div className="flex min-h-screen flex-col bg-canvas">
        <TopBar forPerson />
        <main className="flex flex-1 items-center justify-center p-4">
          <Card className="w-full max-w-sm" data-testid="app-list">
            <EmptyState
              title="Your apps"
              body="Open one of these. For anything else, ask your administrator."
              action={
                <ul className="flex flex-col items-center gap-2">
                  {asked.apps!.map((app) => (
                    <li key={app.name}>
                      <a href={app.href} className={buttonClasses()}>{app.title}</a>
                    </li>
                  ))}
                </ul>
              }
            />
          </Card>
        </main>
      </div>
    )
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <TopBar forPerson />
      <main className="flex flex-1 items-center justify-center p-4">
        <Card className="w-full max-w-sm" data-testid="no-access">
          {asked?.state === 'declined' ? (
            <EmptyState
              title={`You don't have access to ${asked.title}`}
              body="An admin declined your request. Ask your manager if you need it."
            />
          ) : asked?.state === 'waiting' ? (
            <EmptyState
              title={`You don't have access to ${asked.title} yet`}
              body="An admin has been told. Once they give you access, sign in again."
            />
          ) : (
            <EmptyState
              title="You don't have access to anything here yet"
              body={`Ask your administrator to give ${name ? `you (${name})` : 'you'} access, then sign in again.`}
            />
          )}
        </Card>
      </main>
    </div>
  )
}
