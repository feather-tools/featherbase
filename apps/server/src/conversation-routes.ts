import { Hono } from 'hono'
import { makeTicketFrom } from './comment-ticket'
import { closeQuestion, followConversation, passQuestionOn, peopleToAsk, peopleToMention } from './conversation'
import { questionsAndNotes, waitingQuestions } from './questions-and-notes'
import { viewerOf, who, type Env } from './route-context'

// #1654: what a conversation needs beyond its comments, which are read with the record's activity and saved like any row.
export const conversationRoutes = new Hono<Env>()

const body = (c: { req: { json: () => Promise<unknown> } }) => c.req.json().then((v) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>, () => ({}) as Record<string, unknown>)

conversationRoutes.post('/api/conversation/:table/:name/follow', async (c) =>
  c.json(await followConversation({ table: c.req.param('table'), row_id: c.req.param('name') }, (await body(c)).mode, who(c))))
conversationRoutes.get('/api/conversation/:table/:name/people', async (c) =>
  c.json({ people: await (c.req.query('for') === 'mention' ? peopleToMention : peopleToAsk)({ table: c.req.param('table'), row_id: c.req.param('name') }, c.req.query('q') ?? '', who(c)) }))
conversationRoutes.post('/api/questions/:id/pass_on', async (c) => c.json(await passQuestionOn(c.req.param('id'), await body(c), who(c))))
conversationRoutes.post('/api/questions/:id/close', async (c) => c.json(await closeQuestion(c.req.param('id'), await body(c), who(c))))

conversationRoutes.post('/api/comments/:id/ticket', async (c) => c.json(await makeTicketFrom(c.req.param('id'), (await body(c)).title, who(c))))

conversationRoutes.get('/api/questions_and_notes', async (c) => c.json({ ...(await questionsAndNotes(c.req.query(), who(c))), viewer: viewerOf(c) }))
conversationRoutes.get('/api/questions_and_notes/waiting', async (c) => c.json({ count: await waitingQuestions(who(c)) }))
