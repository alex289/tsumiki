import { expect, test } from 'vitest'
import { suggest } from './suggest'
import type { WikiTarget } from './wiki'

const issue = (key: string, title: string, projectId = 'web'): WikiTarget => ({
  kind: 'issue',
  id: key,
  key,
  title,
  projectId,
  status: 'Todo',
  color: '#000',
})
const sources = {
  projectId: 'web',
  targets: [
    { kind: 'doc', id: 'doc', title: 'Launch plan', projectId: 'web' } as const,
    issue('API-2', 'Launch the API', 'api'),
    issue('WEB-1', 'Publish 2 posts'),
    issue('WEB-2', 'Launch'),
  ],
  members: [
    { userId: 'sam', name: 'Sam Lee', email: 'sam@example.org' },
    { userId: 'kim', name: 'Kim', email: 'kim@example.org' },
    { userId: 'kim2', name: 'kim', email: 'other@example.org' },
  ],
}
// The cursor is at the "|".
function at(text: string) {
  const cursor = text.indexOf('|')
  return suggest(text.replace('|', ''), cursor, sources)
}
const inserts = (text: string) => at(text)?.options.map((o) => o.insert)

test('[[ offers docs and issues and replaces brackets that are already closed', () => {
  expect(inserts('See [[|')).toEqual(['[[Launch plan]]', '[[WEB-1]]', '[[WEB-2]]', '[[API-2]]'])
  expect(inserts('See [[launch p|')).toEqual(['[[Launch plan]]'])
  expect(at('See [[web-1|]] now')).toMatchObject({ from: 4, to: 13 })
  expect(at('First\n[[WEB-1|] now')).toMatchObject({ from: 6, to: 14 })
  expect(at('[[WEB-1]]|')).toBeNull()
})

test('# offers issues by number, key or title, but leaves headings alone', () => {
  expect(inserts('Like #2|')).toEqual(['[[WEB-2]]', '[[API-2]]', '[[WEB-1]]'])
  expect(inserts('(#publish|')).toEqual(['[[WEB-1]]'])
  expect(inserts('Like #|')).toHaveLength(3)
  expect(inserts('#web-1|')).toEqual(['[[WEB-1]]'])
  for (const text of ['#|', '##|', '# |', 'a\n#|', 'C#|', 'page#web|', '#web 1|'])
    expect(at(text), text).toBeNull()
})

test('@ offers members by any part of the name and uses the email for a shared name', () => {
  expect(inserts('Hi @|')).toEqual(['@Sam Lee ', '@kim@example.org ', '@other@example.org '])
  expect(inserts('@Sam Lee and @le|')).toEqual(['@Sam Lee '])
  expect(inserts('@sam l|')).toEqual(['@Sam Lee '])
  expect(at('@le| can')).toMatchObject({ from: 0, to: 4 })
  expect(inserts('@kim@ex|')).toEqual(['@kim@example.org '])
  // A finished name no longer takes the Enter key.
  for (const text of ['@Sam Lee|', '@Sam Lee |', '@Sam Lee can|', 'sam@example|', '@ |', '@am|'])
    expect(at(text), text).toBeNull()
  expect(inserts('@Sam Lee see #web-1|')).toEqual(['[[WEB-1]]'])
})

test('nothing is offered in code and inside a link', () => {
  for (const text of ['`@s|`', '```\n@s|\n```', '    #web|', '[see @s|](https://example.org)'])
    expect(at(text), text).toBeNull()
  expect(inserts('`code` @s|')).toEqual(['@Sam Lee '])
})
