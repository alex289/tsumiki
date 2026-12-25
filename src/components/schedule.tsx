import { z } from 'zod'
import { TimePicker } from './time-picker'
import { DatePicker } from './date-picker'
import { frequencies, type Frequency } from '../lib/recurrence'
import { useState } from 'react'
import { BellPlus, X } from 'lucide-react'
import { dueFields, instant, type Due } from '../lib/dates'
import type { Rule } from '../lib/reminders'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { useProject } from './projects'

const ruleTypes = [
  { value: 'absolute', label: 'At date and time' },
  { value: 'before', label: 'Minutes before' },
  { value: 'calendar', label: 'Days before' },
]

export const repeatItems: { value: Frequency | ''; label: string }[] = [
  { value: '', label: 'Does not repeat' },
  ...frequencies.map((f) => ({ value: f, label: f[0].toUpperCase() + f.slice(1) })),
]

type Item = Due & { reminders: Rule[] }
type DraftRule =
  | Exclude<Rule, { kind: 'absolute' }>
  | { kind: 'absolute'; date: string; time: string }
function draft(rule: Rule, zone: string): DraftRule {
  if (rule.kind !== 'absolute') return rule
  return { kind: 'absolute', ...dueFields({ dueAt: new Date(rule.at), dueDate: null }, zone) }
}
// A deliberate opt-out has to survive a diff against an empty reminder list.
export function changedFields<T extends object>(initial: object, fields: T, data: FormData) {
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([key, value]) =>
        (key === 'reminders' && data.has('custom')) ||
        JSON.stringify(value) !== JSON.stringify(initial[key as keyof typeof initial]),
    ),
  )
}

// Validate typed dates before converting wall times to instants.
export function readSchedule(data: FormData, zone: string) {
  try {
    return parseSchedule(data, zone)
  } catch {
    return null
  }
}
function parseSchedule(data: FormData, zone: string) {
  const date = String(data.get('date') ?? '')
  const time = String(data.get('time') ?? '')
  if (date) z.iso.date().parse(date)
  const dueAt = date && time ? instant(date, time, zone) : null
  const dueDate = date && !time ? date : null
  const reminders = data.getAll('rule').map((kind, i): Rule => {
    const value = String(data.get('value' + i))
    if (kind === 'absolute') {
      const day = z.iso.date().parse(value)
      return { kind, at: instant(day, String(data.get('clock' + i)), zone).toISOString() }
    }
    if (kind === 'calendar')
      return { kind, days: Number(value), time: String(data.get('clock' + i)) }
    return { kind: 'before', minutes: Number(value) }
  })
  return { dueAt, dueDate, ...(reminders.length || data.has('custom') ? { reminders } : {}) }
}

export function Schedule({ item, locked }: { item?: Item; locked?: boolean }) {
  const { account } = useProject()
  const zone = account.timeZone
  const initial = dueFields(item, zone)
  const [date, setDate] = useState(initial.date)
  const [time, setTime] = useState(initial.time)
  const [rules, setRules] = useState(() => item?.reminders.map((rule) => draft(rule, zone)) ?? [])
  const [custom, setCustom] = useState(false)
  const defaultValue = time ? account.defaults.timedMinutes : account.defaults.allDayTime
  function change(next: DraftRule[]) {
    setCustom(true)
    setRules(next)
  }
  function newRule(kind: string): DraftRule {
    if (kind === 'calendar') return { kind, days: 1, time: '18:00' }
    if (kind === 'before') return { kind, minutes: 30 }
    return draft({ kind: 'absolute', at: new Date(Date.now() + 3600000).toISOString() }, zone)
  }
  return (
    <fieldset className="@container grid min-w-0 gap-2">
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-3 max-[380px]:grid-cols-1">
        <div className="grid gap-1.5">
          <Label htmlFor="schedule-date">Due date</Label>
          <DatePicker
            id="schedule-date"
            label="Due date"
            zone={zone}
            name="date"
            disabled={locked}
            value={date}
            onChange={(next) => {
              setDate(next)
              if (!next) setTime('')
            }}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="schedule-time">Time (optional)</Label>
          <TimePicker
            id="schedule-time"
            label="Time (optional)"
            name="time"
            value={time}
            onChange={setTime}
            disabled={locked || !date}
          />
        </div>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm font-medium">
          Reminders <span className="text-xs font-normal text-subtle">Only you · {zone}</span>
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            change([...rules, newRule(time ? 'before' : date ? 'calendar' : 'absolute')])
          }
        >
          <BellPlus />
          Add reminder
        </Button>
      </div>
      {custom && <input type="hidden" name="custom" />}
      {!custom &&
        !rules.length &&
        date &&
        defaultValue !== null &&
        (date !== initial.date || time !== initial.time) && (
          <div className="flex items-center justify-between text-xs">
            Default reminder · {time ? defaultValue + ' min before' : defaultValue}
            <Button type="button" variant="ghost" size="sm" onClick={() => change([])}>
              Skip
            </Button>
          </div>
        )}
      {rules.map((r, i) => {
        function update(next: DraftRule) {
          change(rules.map((old, j) => (j === i ? next : old)))
        }
        const value = r.kind === 'absolute' ? r.date : r.kind === 'before' ? r.minutes : r.days
        return (
          <div
            key={i}
            className="flex flex-wrap items-end gap-1.5 @max-md:rounded-md @max-md:bg-muted @max-md:p-2"
          >
            {/* Forms omit a selected option that is disabled, which would shift all later rules. */}
            <input type="hidden" name="rule" value={r.kind} />
            <Select
              value={r.kind}
              items={ruleTypes}
              onValueChange={(next) => {
                if (next) update(newRule(next))
              }}
            >
              <SelectTrigger
                aria-label="Reminder type"
                className="w-36 @max-md:order-first @max-md:w-[calc(100%-2.5rem)]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="absolute">At date and time</SelectItem>
                <SelectItem value="before" disabled={!time}>
                  Minutes before
                </SelectItem>
                <SelectItem value="calendar" disabled={!date}>
                  Days before
                </SelectItem>
              </SelectContent>
            </Select>
            {r.kind === 'absolute' ? (
              <div className="min-w-36 flex-1">
                <DatePicker
                  name={'value' + i}
                  label="Reminder date"
                  zone={zone}
                  required
                  value={r.date}
                  onChange={(date) => update({ ...r, date })}
                />
              </div>
            ) : (
              <Input
                key={r.kind + value}
                className="min-w-20 flex-1"
                aria-label="Reminder value"
                required
                name={'value' + i}
                type="number"
                min={0}
                defaultValue={value}
                onBlur={(e) => {
                  if (!e.target.value) return
                  if (r.kind === 'before') update({ ...r, minutes: Number(e.target.value) })
                  else update({ ...r, days: Number(e.target.value) })
                }}
              />
            )}
            {r.kind !== 'before' && (
              <TimePicker
                label="Reminder time"
                className="w-32 @max-md:flex-1"
                name={'clock' + i}
                value={r.time}
                required
                onChange={(time) => update({ ...r, time })}
              />
            )}
            <Button
              aria-label="Remove reminder"
              className="@max-md:order-first"
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => change(rules.filter((_, j) => i !== j))}
            >
              <X />
            </Button>
          </div>
        )
      })}
    </fieldset>
  )
}

export function RepeatSelect({
  value,
  compact = false,
}: {
  value?: Frequency | null
  compact?: boolean
}) {
  return (
    <Select name="repeat" defaultValue={value ?? ''} items={repeatItems}>
      <SelectTrigger
        id={compact ? undefined : 'todo-repeat'}
        aria-label="Repeat"
        size={compact ? 'sm' : 'default'}
        className={compact ? 'mb-2 ml-2 inline-flex bg-background text-xs' : 'w-full'}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {repeatItems.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
