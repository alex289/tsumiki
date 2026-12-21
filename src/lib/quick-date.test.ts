import { test, expect } from 'vitest'
import { quickDate } from './quick-date'
test('quick entry keeps titles and evaluates calendar phrases across DST in the profile zone', () => {
  const parse = (s: string) => quickDate(s, 'Europe/Berlin', new Date('2026-03-28T22:15:00Z'))
  for (const phrase of ['morgen 9 Uhr', 'tomorrow at 9am', 'morgen 9h']) {
    expect(parse('Check ' + phrase + ' backup')).toEqual({
      title: 'Check backup',
      dueAt: new Date('2026-03-29T07:00Z'),
      dueDate: null,
    })
  }
  expect(parse('Test Fr 18:00')?.dueAt).toEqual(new Date('2026-04-03T16:00Z'))
  expect(parse('Test tomorrow')).toMatchObject({
    title: 'Test',
    dueDate: '2026-03-29',
    dueAt: null,
  })
  expect(parse('Check in 2 minutes')?.dueAt).toEqual(new Date('2026-03-28T22:17Z'))
  expect(parse('Read chapter 2')).toBeNull()
  expect(parse('tomorrow')).toBeNull()
})
