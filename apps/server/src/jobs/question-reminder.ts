import { registerJob } from '../jobs'
import { remindUnansweredQuestions } from '../conversation'

// #1654: hourly (the `remind_questions` Scheduled Job row, migration 0193), one reminder about each question whose
// day passed without an answer.
registerJob('remind_questions', async (_payload, ctx) => {
  ctx.setResult(`reminded about ${await remindUnansweredQuestions()} question(s)`)
})
