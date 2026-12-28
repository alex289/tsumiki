import { dueLabel, instant, local } from './dates.ts'

export type SnoozeState = {
  snoozedAt: Date | null
  snoozedUntil: Date | null
}

export type SnoozeValue = Date | 'indefinite' | null

export function isSnoozed(item: SnoozeState, now = new Date()): boolean {
  if (!item.snoozedAt) return false
  return item.snoozedUntil === null || item.snoozedUntil > now
}

export function snoozeValue(item: SnoozeState, now = new Date()): SnoozeValue {
  if (!isSnoozed(item, now)) return null
  return item.snoozedUntil ?? 'indefinite'
}

export function snoozeLabel(
  item: SnoozeState,
  zone: string,
  now = new Date(),
  today?: string,
): string {
  if (!isSnoozed(item, now)) return ''
  if (!item.snoozedUntil) return 'Indefinitely'
  return dueLabel(
    { dueAt: item.snoozedUntil, dueDate: null },
    zone,
    today ?? local(now, zone).toPlainDate().toString(),
  )
}

export type IssueSnoozeChoice = 'hour' | 'evening' | 'morning' | 'nextWeek'

export function issueSnoozeTime(choice: IssueSnoozeChoice, now: Date, zone: string): Date | null {
  // Whole minutes match the date/time editor, which has no seconds.
  if (choice === 'hour') return new Date(Math.ceil(now.getTime() / 60000 + 60) * 60000)
  const today = local(now, zone).toPlainDate()
  if (choice === 'evening') {
    const evening = instant(today.toString(), '20:00', zone)
    return evening > now ? evening : null
  }
  if (choice === 'morning') return instant(today.add({ days: 1 }).toString(), '08:00', zone)
  return instant(today.add({ days: 8 - today.dayOfWeek }).toString(), '08:00', zone)
}
