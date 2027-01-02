// #2034: what the one-file copy of a prototype answers in place of a server.
import { expect, test } from 'vitest'
import { recordedAnswer, type Answer } from '../prototype-file/replay'

const answers: Answer[] = [
  { method: 'GET', path: '/api/rows?table=Visit&page=1', status: 200, body: { rows: ['first'] } },
  { method: 'GET', path: '/api/rows?table=Visit&page=2', status: 200, body: { rows: ['second'] } },
  { method: 'POST', path: '/api/seen', status: 201, body: { seen: true } },
]

test('the same question gets the answer recorded for it', () => {
  expect(recordedAnswer(answers, 'GET', '/api/rows?table=Visit&page=1')).toMatchObject({ status: 200, body: { rows: ['first'] } })
  expect(recordedAnswer(answers, 'POST', '/api/seen')).toMatchObject({ status: 201, body: { seen: true } })
})

test('another question of the same address gets the last answer recorded for that address', () => {
  expect(recordedAnswer(answers, 'GET', '/api/rows?table=Visit&page=9')).toMatchObject({ body: { rows: ['second'] } })
})

test('a read never recorded is not found; a write never recorded is acknowledged and changes nothing', () => {
  expect(recordedAnswer(answers, 'GET', '/api/people')).toMatchObject({ status: 404 })
  expect(recordedAnswer(answers, 'GET', '/api/seen')).toMatchObject({ status: 404 })
  expect(recordedAnswer(answers, 'PUT', '/api/rows')).toEqual({ status: 200, body: { ok: true } })
})
