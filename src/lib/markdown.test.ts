import { wikiSpans, replaceWiki } from './wiki'
import { expect, test } from 'vitest'
import { outline, toggleTask } from './markdown'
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

test('toggleTask toggles task items by index and preserves surrounding Markdown verbatim', () => {
  const body =
    'Intro with ` - [ ] inline`\r\n\r\n```md\r\n- [ ] fenced\r\n```\r\n\r\n- plain item\r\n- [ ] first [[Doc]] ![[pic.png|200]]\r\n  - [x] nested child\r\n- [X] uppercase checked\r\n1. [ ] ordered task\r\n> - [ ] quoted task\r\n- [ ] has [x] in text'

  expect(toggleTask(body, 0)).toBe(body.replace('- [ ] first', '- [x] first'))
  expect(toggleTask(body, 1)).toBe(body.replace('  - [x] nested child', '  - [ ] nested child'))
  expect(toggleTask(body, 2)).toBe(
    body.replace('- [X] uppercase checked', '- [ ] uppercase checked'),
  )
  expect(toggleTask(body, 3)).toBe(body.replace('1. [ ] ordered task', '1. [x] ordered task'))
  expect(toggleTask(body, 4)).toBe(body.replace('> - [ ] quoted task', '> - [x] quoted task'))
  expect(toggleTask(body, 5)).toBe(body.replace('- [ ] has [x] in text', '- [x] has [x] in text'))
})

test('toggleTask handles nested tasks under plain items, multiline items, and tabs', () => {
  const body = '- plain\n  - [ ] nested\n* [\t] tabbed\n-\n  [ ] wrapped\n> -\n>   [X] quoted wrap'
  expect(toggleTask(body, 0)).toBe(body.replace('  - [ ] nested', '  - [x] nested'))
  expect(toggleTask(body, 1)).toBe(body.replace('* [\t] tabbed', '* [x] tabbed'))
  expect(toggleTask(body, 2)).toBe(body.replace('  [ ] wrapped', '  [x] wrapped'))
  expect(toggleTask(body, 3)).toBe(body.replace('>   [X] quoted wrap', '>   [ ] quoted wrap'))
})

test('toggleTask returns null for out-of-range or invalid indices and non-task lists', () => {
  expect(toggleTask('- [ ] only one', -1)).toBeNull()
  expect(toggleTask('- [ ] only one', 1)).toBeNull()
  expect(toggleTask('- [ ] only one', 0.5)).toBeNull()
  expect(toggleTask('- [ ] only one', Number.NaN)).toBeNull()
  expect(toggleTask('- plain\n\n```\n- [ ] code\n```', 0)).toBeNull()
})
