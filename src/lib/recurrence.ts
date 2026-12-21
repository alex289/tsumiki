import { Temporal } from '@js-temporal/polyfill'
import { instant, local, type Due } from './dates.ts'
export const frequencies = ['daily', 'weekly', 'monthly'] as const
export type Frequency = (typeof frequencies)[number]
export type Anchor = { day: number; time: string | null; zone: string }

export function anchor(due: Due, zone: string): Anchor {
  const at = due.dueAt && local(due.dueAt, zone)
  return {
    day: at?.day ?? Temporal.PlainDate.from(due.dueDate!).day,
    time: at?.toPlainTime().toString() ?? null,
    zone,
  }
}
export function nextDue(due: Due, frequency: Frequency, original: Anchor, now: Date): Due {
  const { zone, day, time } = original
  const last = due.dueAt
    ? local(due.dueAt, zone).toPlainDate()
    : Temporal.PlainDate.from(due.dueDate!)
  const today = local(now, zone).toPlainDate()
  const step = frequency === 'weekly' ? 7 : 1
  let n = Math.max(
    1,
    frequency === 'monthly'
      ? (today.year - last.year) * 12 + today.month - last.month
      : Math.floor(last.until(today).days / step),
  )
  // Start near today's date even when a todo has been untouched for years.
  for (; ; n++) {
    const next =
      frequency === 'monthly'
        ? last.add({ months: n }).with({ day }, { overflow: 'constrain' })
        : last.add({ days: n * step })
    if (time) {
      const at = instant(next.toString(), time, zone)
      if (at > now) return { dueDate: null, dueAt: at }
    } else if (Temporal.PlainDate.compare(next, today) >= 0)
      return { dueDate: next.toString(), dueAt: null }
  }
}
