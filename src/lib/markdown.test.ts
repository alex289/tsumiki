import { expect, test } from 'vitest'
import { outline } from './markdown'
test('a document outline tracks actual Markdown headings and their source positions', () => {
  const body = '# **Roadmap**\n\n```\n## Example\n```\n\nRelease\n---'
  expect(outline(body)).toEqual([
    { title: 'Roadmap', depth: 1, offset: 0 },
    { title: 'Release', depth: 2, offset: body.indexOf('Release') },
  ])
})
