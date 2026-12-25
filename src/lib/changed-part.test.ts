import { expect, test } from 'vitest'
import { changedPart } from './changed-part'

test('only the changed part of a text is replaced', () => {
  for (const [before, after, part] of [
    ['one two three', 'one 2 three', { from: 4, to: 7, insert: '2' }],
    ['ab', 'ab', undefined],
    ['', 'new', { from: 0, to: 0, insert: 'new' }],
    ['old', '', { from: 0, to: 3, insert: '' }],
    // Repeated characters must not be counted from both sides.
    ['aa', 'aaa', { from: 2, to: 2, insert: 'a' }],
    ['aaa', 'aa', { from: 2, to: 3, insert: '' }],
    ['a\nb', 'a\r\nb', undefined],
    ['a\nb', 'a\r\nb\r\nc', { from: 3, to: 3, insert: '\nc' }],
  ] as const) {
    expect(changedPart(before, after)).toEqual(part)
    if (part)
      expect(before.slice(0, part.from) + part.insert + before.slice(part.to)).toBe(
        after.replaceAll('\r', ''),
      )
  }
})
