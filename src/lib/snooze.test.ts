import { expect, test } from 'vitest'
import { isSnoozed, issueSnoozeTime, snoozeLabel, snoozeValue } from './snooze'

test('isSnoozed, snoozeValue and snoozeLabel distinguish active, timed, indefinite and expired snoozes', () => {
  const now = new Date('2026-12-28T12:00:00Z')
  const future = new Date('2026-12-29T08:00:00Z')
  const past = new Date('2026-12-28T11:59:00Z')

  expect(isSnoozed({ snoozedAt: null, snoozedUntil: null }, now)).toBe(false)
  expect(snoozeValue({ snoozedAt: null, snoozedUntil: null }, now)).toBeNull()
  expect(snoozeLabel({ snoozedAt: null, snoozedUntil: null }, 'UTC', now)).toBe('')

  expect(isSnoozed({ snoozedAt: past, snoozedUntil: null }, now)).toBe(true)
  expect(snoozeValue({ snoozedAt: past, snoozedUntil: null }, now)).toBe('indefinite')
  expect(snoozeLabel({ snoozedAt: past, snoozedUntil: null }, 'UTC', now)).toBe('Indefinitely')

  expect(isSnoozed({ snoozedAt: past, snoozedUntil: future }, now)).toBe(true)
  expect(snoozeValue({ snoozedAt: past, snoozedUntil: future }, now)).toEqual(future)
  expect(snoozeLabel({ snoozedAt: past, snoozedUntil: future }, 'UTC', now)).toContain('08:00')

  expect(isSnoozed({ snoozedAt: past, snoozedUntil: past }, now)).toBe(false)
  expect(snoozeValue({ snoozedAt: past, snoozedUntil: past }, now)).toBeNull()
  expect(snoozeLabel({ snoozedAt: past, snoozedUntil: past }, 'UTC', now)).toBe('')
})

test('issueSnoozeTime computes presets in the profile time zone across DST', () => {
  const zone = 'America/New_York'
  // Saturday 2026-03-07 19:58:10 EST (00:58:10Z on 2026-03-08); DST starts at 02:00 EST on Sunday.
  const now = new Date('2026-03-08T00:58:10Z')
  expect(issueSnoozeTime('hour', now, zone)).toEqual(new Date('2026-03-08T01:59:00Z'))
  expect(issueSnoozeTime('evening', now, zone)).toEqual(new Date('2026-03-08T01:00:00Z'))
  expect(issueSnoozeTime('evening', new Date('2026-03-08T01:00:00Z'), zone)).toBeNull()
  // Sunday 08:00 EDT = 12:00Z
  expect(issueSnoozeTime('morning', now, zone)).toEqual(new Date('2026-03-08T12:00:00Z'))
  // Next Monday 08:00 EDT = 2026-03-09 12:00Z
  expect(issueSnoozeTime('nextWeek', now, zone)).toEqual(new Date('2026-03-09T12:00:00Z'))
})
