// What the one-file copy of a prototype answers instead of a server (#2034): the answer recorded for the same method
// and address; else the last one recorded for the same path, whatever was asked of it. A read never recorded is
// "not found"; a write is acknowledged and changes nothing.
export interface Answer { method: string; path: string; status: number; body: unknown }
export interface Recording { path: string; storage: Record<string, string>; answers: Answer[] }

const pathOnly = (path: string) => path.split('?')[0]

export function recordedAnswer(answers: Answer[], method: string, asked: string): { status: number; body: unknown } {
  const found = answers.find((answer) => answer.method === method && answer.path === asked)
    ?? [...answers].reverse().find((answer) => answer.method === method && pathOnly(answer.path) === pathOnly(asked))
  if (found) return found
  return method === 'GET' ? { status: 404, body: { error: { type: 'NotFoundError', message: 'Not in this copy of the prototype' } } } : { status: 200, body: { ok: true } }
}
