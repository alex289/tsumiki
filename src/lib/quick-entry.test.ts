import { expect, test } from 'vitest'
import { completeToken, parseEntry, suggestTokens } from './quick-entry'
import { byDue, workGroup } from './work'

const context = {
  projects: [
    { id: 'p1', key: 'WEB', name: 'Website' },
    { id: 'p2', key: 'OPS', name: 'Home Lab' },
  ],
  members: [
    { userId: 'u1', name: 'Alex Doe' },
    { userId: 'u2', name: 'Sam Lee' },
    { userId: 'u3', name: 'Sam Fox' },
  ],
  userId: 'u1',
  zone: 'Europe/Berlin',
}

test('one line sets project, person, priority and date and leaves the title', () => {
  const entry = parseEntry('Fix login #web 2099-04-04 !HIGH @me', context)
  expect(entry).toMatchObject({
    title: 'Fix login',
    projectId: 'p1',
    assigneeId: 'u1',
    priority: 'High',
    dueDate: '2099-04-04',
  })
  expect(parseEntry('Swap disk #home-lab @sam-fox', context)).toMatchObject({
    title: 'Swap disk',
    projectId: 'p2',
    assigneeId: 'u3',
  })
})
test('unknown and ambiguous tokens stay in the title', () => {
  expect(parseEntry('Close #123 for @sam ! please!', context)).toMatchObject({
    title: 'Close #123 for @sam ! please!',
    projectId: undefined,
    assigneeId: undefined,
    priority: undefined,
  })
})
test('email addresses stay whole, even when a part looks like a date', () => {
  for (const address of [
    '@2378a1a2-092d-4f81-b19b-db71b080161f@example.org',
    '@anna-14d@example.org',
    'max-2099-04-04@example.org',
  ]) {
    expect(parseEntry('Ask ' + address, context)).toMatchObject({
      title: 'Ask ' + address,
      dueDate: null,
      dueAt: null,
    })
    expect(parseEntry('Ask ' + address + ' 2099-05-05 again', context)).toMatchObject({
      title: 'Ask ' + address + ' again',
      dueDate: '2099-05-05',
    })
  }
})
test('a date can stay in the title', () => {
  expect(parseEntry('Plan 2099-04-04', context, true)).toMatchObject({
    title: 'Plan 2099-04-04',
    dueDate: null,
  })
})
test('suggests matching tokens until one is complete', () => {
  expect(suggestTokens('Fix #', context)).toEqual(['#website', '#home-lab'])
  expect(suggestTokens('Fix @s', context)).toEqual(['@sam-lee', '@sam-fox'])
  expect(suggestTokens('Fix !h', context)).toEqual(['!high'])
  expect(suggestTokens('Fix !high', context)).toEqual([])
  expect(suggestTokens('Fix', context)).toEqual([])
  expect(completeToken('Fix #we', '#website')).toBe('Fix #website ')
})

test('work is grouped by ownership first and then by urgency', () => {
  const now = new Date('2026-12-23T12:00:00Z')
  const item = {
    dueAt: null,
    dueDate: null,
    snoozedAt: null,
    snoozedUntil: null,
    completedAt: null,
    mine: true,
    assigneeId: 'u1',
  }
  const group = (change: object, started = false) =>
    workGroup({ ...item, ...change }, started, now, 'Europe/Berlin')
  expect(group({ dueDate: '2026-12-22' })).toBe('Overdue')
  expect(group({ dueDate: '2026-12-23' }, true)).toBe('Today')
  expect(group({}, true)).toBe('In progress')
  expect(group({})).toBe('No date')
  expect(group({ mine: false, assigneeId: null, dueDate: '2026-12-22' })).toBe('Unassigned todos')
  expect(group({ mine: false, assigneeId: 'u2' })).toBe('Assigned to others')
  expect(group({ completedAt: now })).toBe('Completed')
  expect(group({ dueDate: '2026-12-22', snoozedAt: now, snoozedUntil: null })).toBe('Snoozed')
  expect(
    group({
      dueDate: '2026-12-22',
      snoozedAt: now,
      snoozedUntil: new Date('2026-12-24T08:00:00Z'),
    }),
  ).toBe('Snoozed')
  expect(
    group({
      dueDate: '2026-12-22',
      snoozedAt: new Date('2026-12-23T10:00:00Z'),
      snoozedUntil: new Date('2026-12-23T11:00:00Z'),
    }),
  ).toBe('Overdue')
  expect(group({ completedAt: now, snoozedAt: now, snoozedUntil: null })).toBe('Completed')
  expect(group({ mine: false, assigneeId: 'u2', snoozedAt: now, snoozedUntil: null })).toBe(
    'Assigned to others',
  )
  const timed = { dueAt: new Date('2026-12-23T08:00:00Z'), dueDate: null }
  const day = { dueAt: null, dueDate: '2026-12-23' }
  const none = { dueAt: null, dueDate: null }
  expect([none, day, timed].sort(byDue)).toEqual([timed, day, none])
  expect(byDue(none, none)).toBe(0)
})
