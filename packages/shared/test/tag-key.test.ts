// #1656: what makes two spellings one tag.
import { expect, test } from 'vitest'
import { tagKey } from '../src'

test('capitals, spaces, hyphens and underscores do not make another tag', () => {
  expect(['Follow up', 'follow-up', ' FOLLOW  UP ', 'follow_up', 'FollowUp'].map(tagKey)).toEqual(Array(5).fill('followup'))
})
test('any other sign or letter does', () => {
  expect(new Set(['C', 'C++', 'C#', 'v1.2', 'v12', 'அவசரம்', 'அவசர'].map(tagKey)).size).toBe(7)
})
test('a letter with its mark is the same however it was typed', () => {
  expect(tagKey('Cafe\u0301')).toBe(tagKey('Caf\u00e9'))
})
test('a tag of nothing but hyphens is itself', () => {
  expect(tagKey(' -- ')).toBe('--')
  expect(tagKey('-')).not.toBe(tagKey('--'))
})
