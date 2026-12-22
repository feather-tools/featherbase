// UI-026: a saved dashboard as the Admin's page. The part is the UI kit's (#1664), the same one a package's page shows; it
// reads through the Admin's client. The Admin's own words and ways back say when one can't be opened.
import { Dashboard } from '@featherbase/ui-kit'
import { CannotShow } from './CannotShow'

export function DashboardView({ name }: { name: string }) {
  return <Dashboard name={name} title="h1" problem={(error, retry) => <CannotShow error={error} what="dashboard" named={name} onRetry={retry} />} />
}
