import { expect, test } from 'vitest'
import { ruleLabel } from './reminders'

test('describes reminders in the largest whole unit', () => {
  const before = (minutes: number) => ruleLabel({ kind: 'before', minutes }, 'UTC')
  expect(before(0)).toBe('When due')
  expect(before(1)).toBe('1 minute before')
  expect(before(90)).toBe('90 minutes before')
  expect(before(120)).toBe('2 hours before')
  expect(before(1440)).toBe('1 day before')
  const calendar = (days: number) => ruleLabel({ kind: 'calendar', days, time: '18:00' }, 'UTC')
  expect(calendar(0)).toBe('Same day, 18:00')
  expect(calendar(1)).toBe('1 day before, 18:00')
  expect(ruleLabel({ kind: 'absolute', at: '2026-03-08T12:00:00.000Z' }, 'America/New_York')).toBe(
    'Sun, Mar 8, 08:00',
  )
})
