// RPT-005: a script report as the Admin's page. The part is the UI kit's (#1666), the same one an app's page shows; the
// Admin's own words and ways back say when one can't be opened, and choices read in the person's language.
import { ScriptReport } from '@featherbase/ui-kit'
import { useI18n } from '../lib/i18n'
import { CannotShow } from './CannotShow'

export function ScriptReportView({ name }: { name: string }) {
  const { t } = useI18n()
  return <ScriptReport name={name} heading="h1" translate={t} problem={(error, retry) => <CannotShow error={error} what="report" named={name} onRetry={retry} />} />
}
