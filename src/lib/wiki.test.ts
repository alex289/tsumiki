import { expect, test } from 'vitest'
import { replaceWiki, wikiSpans } from './wiki'

test('a rename reaches titles that Markdown links automatically, but not real links or code', () => {
  const body =
    '[[www.example.com]] `[[www.example.com]]` [text [[www.example.com]]](https://example.org)'
  expect(wikiSpans(body)).toHaveLength(1)
  expect(replaceWiki(body, (key) => (key === 'www.example.com' ? '[[Site]]' : undefined))).toBe(
    '[[Site]]' + body.slice('[[www.example.com]]'.length),
  )
})

test('links are found in every position around automatic links', () => {
  const body =
    '# [[a@example.org]] and [[Plan]]\n\n- **[[https://example.org/a]]** www.example.org [[Next]]'
  expect(wikiSpans(body).map((s) => s.key)).toEqual([
    'a@example.org',
    'plan',
    'https://example.org/a',
    'next',
  ])
})

test('containers, tables and code decide which brackets are links', () => {
  const links = (body: string) => wikiSpans(body).map((s) => s.key)
  expect(
    links('1. Step\n\n   [[A]]\n\n       [[Code]]\n\n> - ```\n>   [[Code]]\n>   ```\n>   [[B]]'),
  ).toEqual(['a', 'b'])
  expect(links('| a | b |\n|---|---|\n| `x | [[A]] |\n| `[[Code]]` | [[B]] |')).toEqual(['a', 'b'])
  expect(links('``[[Code]] ` [[Code]]`` [[A]]\n\n<!-- [[No]]\n\n[[No]] -->\n[[B]]')).toEqual([
    'a',
    'b',
  ])
  expect(links('[[A]](no link [[B]]\n\n[text [[No]]][ref]\n\n[ref]: https://example.org')).toEqual([
    'a',
    'b',
  ])
})

test('hostile text is scanned in linear time and large tables keep every link', () => {
  const hostile = [
    ']',
    '*a_ ',
    '- ',
    '>',
    'a\n=\n',
    '[a](',
    '](<',
    '```a`\n',
    '- a\n ',
    '<a b="',
    '![',
  ]
  const started = Date.now()
  for (const part of hostile) wikiSpans('[[A]]\n\n' + part.repeat(200000 / part.length))
  expect(Date.now() - started).toBeLessThan(5000)
  const spaces = ' '.repeat(200000)
  for (const start of ['a\n:-', 'a\n-', '* *', '<a ', '[a](', '[a]:', '```'])
    wikiSpans('[[A]]\n' + start + spaces + 'x')
  expect(Date.now() - started).toBeLessThan(5000)
  const table = '| a_b | c |\n|---|---|\n' + '| `x_y` **z** | [[Alpha]] |\n'.repeat(5000)
  expect(wikiSpans(table)).toHaveLength(5000)
})
