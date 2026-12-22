import { Temporal } from '@js-temporal/polyfill'

export type Due = { dueAt: Date | null; dueDate: string | null }
export function local(instant: Date, zone: string) {
  return Temporal.Instant.fromEpochMilliseconds(instant.getTime()).toZonedDateTimeISO(zone)
}
export function instant(date: string, time: string, zone: string) {
  return new Date(
    Temporal.PlainDate.from(date).toZonedDateTime({ timeZone: zone, plainTime: time })
      .epochMilliseconds,
  )
}
export function dueFields(item: Due | undefined, zone: string) {
  const at = item?.dueAt && local(item.dueAt, zone)
  return {
    date: at?.toPlainDate().toString() ?? item?.dueDate ?? '',
    time: at?.toPlainTime().toString({ smallestUnit: 'minute' }) ?? '',
  }
}
export function dueLabel(item: Due, zone: string, today?: string) {
  const { date, time } = dueFields(item, zone)
  if (!date) return ''
  const day =
    date === today
      ? 'Today'
      : Temporal.PlainDate.from(date).toLocaleString('en', {
          month: 'short',
          day: 'numeric',
          weekday: 'short',
        })
  return day + (time ? ', ' + time : '')
}
export const groups = ['Overdue', 'Today', 'This week', 'Later', 'No date', 'Completed'] as const
export function todoGroup(item: Due & { completedAt: Date | null }, now: Date, zone: string) {
  if (item.completedAt) return 'Completed'
  const { date } = dueFields(item, zone)
  if (!date) return 'No date'
  const today = local(now, zone).toPlainDate()
  if (item.dueAt ? item.dueAt <= now : date < today.toString()) return 'Overdue'
  if (date === today.toString()) return 'Today'
  return date <= today.add({ days: 7 - today.dayOfWeek }).toString() ? 'This week' : 'Later'
}

export function snoozeTime(choice: 'hour' | 'evening' | 'morning', now: Date, zone: string) {
  // Whole minutes survive the reminder form, which has no seconds.
  if (choice === 'hour') return new Date(Math.ceil(now.getTime() / 60000 + 60) * 60000)
  const today = local(now, zone).toPlainDate()
  if (choice === 'morning') return instant(today.add({ days: 1 }).toString(), '08:00', zone)
  const evening = instant(today.toString(), '20:00', zone)
  return evening > now ? evening : null
}
