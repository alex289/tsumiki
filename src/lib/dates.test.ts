import { expect, test } from 'vitest'
import { todoGroup, instant, dueFields } from './dates'
test('groups by local calendar through Sunday, with timed deadlines expiring within the day', () => {
  const now = new Date('2026-03-08T04:30:00Z')
  const zone = 'America/New_York'
  const group = (dueDate: string | null, dueAt: Date | null = null) =>
    todoGroup({ dueDate, dueAt, completedAt: null }, now, zone)
  expect(group('2026-03-06')).toBe('Overdue')
  expect(group('2026-03-07')).toBe('Today')
  expect(group('2026-03-08')).toBe('This week')
  expect(group('2026-03-09')).toBe('Later')
  expect(group(null)).toBe('No date')
  expect(group(null, new Date(now.getTime() - 1))).toBe('Overdue')
  const dueAt = instant('2026-03-08', '08:00', zone)
  expect(dueAt.toISOString()).toBe('2026-03-08T12:00:00.000Z')
  expect(dueFields({ dueAt, dueDate: null }, zone).time).toBe('08:00')
})
