// What a saved dashboard or report says in its own place when it can't be opened: it isn't there, it isn't this person's
// to open, or it could not be read, which offers to try again.
import { Button } from './Button'
import { ProblemPage } from './ProblemPage'

export function CannotOpen({ what, error, name, retry }: { what: 'dashboard' | 'report'; error: Error; name: string; retry: () => void }) {
  const status = (error as { status?: number }).status
  if (status === 404) return <ProblemPage kind="not-found" title={`This ${what} isn’t here`} body={`There is no ${what} named “${name}”. It may have been deleted.`} action={null} />
  if (status === 403) return <ProblemPage kind="no-access" title={`You can’t open this ${what}`} body="Ask your administrator if you need it." action={null} />
  return <ProblemPage kind="failed" title={`This ${what} couldn’t be opened`} body="Try again in a moment." action={<Button onClick={retry}>Try again</Button>} />
}
