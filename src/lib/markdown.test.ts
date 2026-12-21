import { wikiSpans, replaceWiki } from './wiki'
import { expect, test } from 'vitest'
import { outline } from './markdown'
test('a document outline tracks actual Markdown headings and their source positions', () => {
  const body = '# **Roadmap**\n\n```\n## Example\n```\n\nRelease\n---'
  expect(outline(body)).toEqual([
    { title: 'Roadmap', depth: 1, offset: 0 },
    { title: 'Release', depth: 2, offset: body.indexOf('Release') },
  ])
})

test('wiki spans ignore escapes, embeds, Markdown links and code, including fenced examples', () => {
  const body =
    'See [[ Doc ]] and [[WEB-1]] or `[[Sample]]` [see [[Site]]](url) ![[File]] \\[[Escaped]]\n\n```\n[[Example]]\n```'
  expect(wikiSpans(body).map((s) => s.key)).toEqual(['doc', 'web-1'])
  expect(replaceWiki(body, (key) => (key === 'doc' ? '[[Renamed]]' : undefined))).toBe(
    body.replace('[[ Doc ]]', '[[Renamed]]'),
  )
})
test('wikilink titles may include Markdown punctuation', () => {
  expect(wikiSpans('[[Release **notes**]]').map((s) => s.key)).toEqual(['release **notes**'])
})
