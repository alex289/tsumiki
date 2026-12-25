import { expect, test } from 'vitest'
import { initials } from './utils'

test('initials use the first and last word, or two letters of a single name', () => {
  expect(initials('Mika Sommer')).toBe('MS')
  expect(initials(' Ana  de la Cruz ')).toBe('AC')
  expect(initials('Tester')).toBe('TE')
  expect(initials('')).toBe('')
})
