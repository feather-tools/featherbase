// #1772: the word people read for one named piece of work that holds its pages, records and actions together.
// It is "Job" for now and the owner may change it: background jobs and staff job assignments already use the word.
// Every screen and every refusal takes it from here, so changing it is this one edit. In code the thing is a
// `duty`, which clashes with nothing.
export const DUTY_WORD = { one: 'Job', many: 'Jobs', lower: 'job', lowerMany: 'jobs' } as const

/** The Admin's name among the apps, and the name its jobs are given under. No app can take it: it is a reserved root. */
export const ADMIN_APP = 'admin'
export const ADMIN_APP_TITLE = 'Admin'

/** What a closed page or request says when a job would open it: one job, or any one of several. */
export function needsDutyMessage(dutyName: string | readonly string[], appTitle: string): string {
  const names = typeof dutyName === 'string' ? [dutyName] : dutyName
  return `This needs the ${DUTY_WORD.lower} ${names.join(' or ')} in ${appTitle === ADMIN_APP_TITLE ? 'the Admin' : appTitle}. A System Manager can give it.`
}

/** The Admin's own jobs, by the page each opens: the web app's routes and the server's refusals name the same ones. */
export const ADMIN_DUTY = { linkMotherDuckAccounts: 'link_motherduck_accounts', watchHealthAndJobs: 'watch_health_and_jobs' } as const
export const ADMIN_PAGE_DUTY: Readonly<Record<string, { key: string; name: string }>> = {
  'link-motherduck-accounts': { key: ADMIN_DUTY.linkMotherDuckAccounts, name: 'Link MotherDuck Accounts' },
  'instance-health': { key: ADMIN_DUTY.watchHealthAndJobs, name: 'Watch Health And Jobs' },
  jobs: { key: ADMIN_DUTY.watchHealthAndJobs, name: 'Watch Health And Jobs' },
}
