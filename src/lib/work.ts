import { todoGroup, type Due } from './dates.ts'
import { isSnoozed, type SnoozeState } from './snooze.ts'

export const workGroups = [
  'Overdue',
  'Today',
  'In progress',
  'This week',
  'Later',
  'No date',
  'Unassigned todos',
  'Snoozed',
  'Assigned to others',
  'Completed',
] as const

type Work = Due &
  SnoozeState & { completedAt: Date | null; mine: boolean; assigneeId: string | null }

// Work someone has started stays near the top even without a deadline.
export function workGroup(item: Work, started: boolean, now: Date, zone: string) {
  if (item.completedAt) return 'Completed'
  if (!item.mine && item.assigneeId) return 'Assigned to others'
  if (isSnoozed(item, now)) return 'Snoozed'
  if (!item.mine) return 'Unassigned todos'
  const group = todoGroup(item, now, zone)
  return group === 'No date' && started ? 'In progress' : group
}

export function byDue(a: Due, b: Due) {
  const time = (item: Due) =>
    item.dueAt?.getTime() ?? (item.dueDate ? Date.parse(item.dueDate + 'T23:59:59Z') : Infinity)
  const [left, right] = [time(a), time(b)]
  return left === right ? 0 : left - right
}
