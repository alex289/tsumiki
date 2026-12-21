import { z } from 'zod'
import { Temporal } from '@js-temporal/polyfill'
import { instant, dueFields, type Due } from './dates.ts'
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
