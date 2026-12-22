import { expect, test } from 'vitest'
import { parseMarkdown } from '../lib/markdown'
import { withBudget } from './budget'

test('a slow parser is interrupted and the next call works', () => {
  const started = Date.now()
  expect(withBudget(() => parseMarkdown('*a_ '.repeat(20000)), 200)).toBeUndefined()
  expect(Date.now() - started).toBeLessThan(5000)
  expect(withBudget(() => 'result', 1000.5)).toBe('result')
  const nested = (): number => nested() + 1
  expect(withBudget(nested, 1000)).toBeUndefined()
  expect(() =>
    withBudget(() => {
      throw new Error('Unrelated')
    }, 1000),
  ).toThrow('Unrelated')
})
