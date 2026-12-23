import { useRouterState } from '@tanstack/react-router'
import { PageHeader, QuestionsAndNotes as Lists, RecordPagesProvider } from '@featherbase/ui-kit'
import { useOwnRecordPages } from '../components/OpenInApp'
import { usePageTitle } from '../lib/page-title'

/** #1654: the person's own page, in the frame the Starred page has. The address may name one question (`#<its id>`). */
export function QuestionsAndNotes() {
  usePageTitle('Questions And Notes')
  const question = useRouterState({ select: (s) => s.location.hash.replace(/^#/, '') || null })
  return (
    <div className="flex flex-col gap-4" data-testid="questions-and-notes-page">
      <PageHeader title="Questions And Notes" status="From every Table and every package. Only from records you can open." />
      <RecordPagesProvider pageFor={useOwnRecordPages()}><Lists question={question} /></RecordPagesProvider>
    </div>
  )
}
