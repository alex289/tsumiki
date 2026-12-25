import { z } from 'zod'
import { Temporal } from '@js-temporal/polyfill'
import { instant, dueFields, dueLabel, type Due } from './dates.ts'
export const minutes = z.int().min(0).max(5256000)
export const clockTime = z.iso.time({ precision: -1 })
export const ruleSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('absolute'), at: z.iso.datetime() }),
  z.strictObject({ kind: z.literal('before'), minutes }),
  z.strictObject({ kind: z.literal('calendar'), days: z.int().min(0).max(3650), time: clockTime }),
])
export type Rule = z.infer<typeof ruleSchema>
export function fireTime(due: Due, rule: Rule, zone: string) {
  if (rule.kind === 'absolute') return new Date(rule.at)
  if (rule.kind === 'before')
    return due.dueAt ? new Date(due.dueAt.getTime() - rule.minutes * 60000) : null
  const { date } = dueFields(due, zone)
  return date
    ? instant(
        Temporal.PlainDate.from(date).subtract({ days: rule.days }).toString(),
        rule.time,
        zone,
      )
    : null
}

const units = [
  [1440, 'day'],
  [60, 'hour'],
  [1, 'minute'],
] as const
// "2 hours before" reads better than "120 minutes before".
export function ruleLabel(rule: Rule, zone: string) {
  if (rule.kind === 'absolute') return dueLabel({ dueAt: new Date(rule.at), dueDate: null }, zone)
  if (rule.kind === 'calendar')
    return (
      (rule.days ? rule.days + (rule.days === 1 ? ' day' : ' days') + ' before' : 'Same day') +
      ', ' +
      rule.time
    )
  if (!rule.minutes) return 'When due'
  const [size, unit] = units.find(([size]) => rule.minutes % size === 0)!
  const count = rule.minutes / size
  return count + ' ' + unit + (count === 1 ? '' : 's') + ' before'
}
