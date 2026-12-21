import { expect, test } from 'vitest'
import { resolveLocale } from './i18n'

test.each([
  [undefined, undefined, 'en'],
  ['invalid', 'ja,fr', 'en'],
  [undefined, 'de-CH,de;q=0.9,en;q=0.8', 'de'],
  [undefined, 'DE-at;q=0.1,en;q=0.9', 'en'],
  [undefined, 'fr,de;q=0', 'en'],
  ['de', 'en-US', 'de'],
])('resolves language preference %#', (cookie, header, expected) => {
  expect(resolveLocale(cookie, header)).toBe(expected)
})
