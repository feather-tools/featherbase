import { registerJob } from '../jobs'
import { remindUnansweredQuestions } from '../conversation'

// #1654: hourly (the `remind_questions` Scheduled Job row, migration 0193), one reminder about each question whose
// day passed without an answer.
registerJob('remind_questions', async (_payload, ctx) => {
  const reminded = await remindUnansweredQuestions()
  // #1978: an hour with nothing to remind about says nothing, and leaves no record.
  if (reminded) ctx.setResult(`reminded about ${reminded} question(s)`)
})
