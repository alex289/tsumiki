import { frequencies, type Frequency } from '../lib/recurrence'
import { useState } from 'react'
import { BellPlus, X } from 'lucide-react'
import { dueFields, instant, type Due } from '../lib/dates'
import type { Rule } from '../lib/reminders'
import { Button } from './ui/button'
import { fieldClass } from './ui/modal'
import { useProject } from './projects'

type Item = Due & { reminders: Rule[] }
function absolute(at: string, zone: string) {
  const { date, time } = dueFields({ dueAt: new Date(at), dueDate: null }, zone)
  return date + 'T' + time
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

// Date inputs accept years that the calendar cannot represent.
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
  const dueAt = date && time ? instant(date, time, zone) : null
  const dueDate = date && !time ? date : null
  const reminders = data.getAll('rule').map((kind, i): Rule => {
    const value = String(data.get('value' + i))
    if (kind === 'absolute') {
      const [day, clock] = value.split('T')
      return { kind, at: instant(day, clock, zone).toISOString() }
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
  const [rules, setRules] = useState(() => item?.reminders ?? [])
  const [custom, setCustom] = useState(false)
  const defaultValue = time ? account.defaults.timedMinutes : account.defaults.allDayTime
  function change(next: Rule[]) {
    setCustom(true)
    setRules(next)
  }
  function newRule(kind: string): Rule {
    if (kind === 'calendar') return { kind, days: 1, time: '18:00' }
    if (kind === 'before') return { kind, minutes: 30 }
    return { kind: 'absolute', at: new Date(Date.now() + 3600000).toISOString() }
  }
  return (
    <fieldset className="grid gap-2 min-w-0">
      <div className="grid grid-cols-2 gap-3">
        <label>
          Due date
          <input
            className={fieldClass}
            type="date"
            name="date"
            disabled={locked}
            value={date}
            onChange={(e) => {
              setDate(e.target.value)
              if (!e.target.value) setTime('')
            }}
          />
        </label>
        <label>
          Time (optional)
          <input
            className={fieldClass}
            type="time"
            name="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            disabled={locked || !date}
          />
        </label>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-subtle">Only you · {zone}</span>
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
        function update(next: Rule) {
          change(rules.map((old, j) => (j === i ? next : old)))
        }
        const value =
          r.kind === 'absolute' ? absolute(r.at, zone) : r.kind === 'before' ? r.minutes : r.days
        return (
          <div key={i} className="flex flex-wrap gap-1 items-end">
            {/* Forms omit a selected option that is disabled, which would shift all later rules. */}
            <input type="hidden" name="rule" value={r.kind} />
            <select
              aria-label="Reminder type"
              className={fieldClass + ' max-w-36'}
              value={r.kind}
              onChange={(e) => update(newRule(e.target.value))}
            >
              <option value="absolute">At date and time</option>
              <option value="before" disabled={!time}>
                Minutes before
              </option>
              <option value="calendar" disabled={!date}>
                Days before
              </option>
            </select>
            <input
              key={r.kind + value}
              className={fieldClass + ' min-w-20 flex-1'}
              aria-label="Reminder value"
              required
              name={'value' + i}
              type={r.kind === 'absolute' ? 'datetime-local' : 'number'}
              min={r.kind === 'absolute' ? undefined : 0}
              defaultValue={value}
              onBlur={(e) => {
                if (!e.target.value) return
                if (r.kind === 'absolute') {
                  const [day, clock] = e.target.value.split('T')
                  update({ ...r, at: instant(day, clock, zone).toISOString() })
                } else if (r.kind === 'before') update({ ...r, minutes: Number(e.target.value) })
                else update({ ...r, days: Number(e.target.value) })
              }}
            />
            {r.kind === 'calendar' && (
              <input
                type="time"
                aria-label="Reminder time"
                className={fieldClass + ' max-w-28'}
                name={'clock' + i}
                value={r.time}
                required
                onChange={(e) => update({ ...r, time: e.target.value })}
              />
            )}
            <Button
              aria-label="Remove reminder"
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
    <select
      id={compact ? undefined : 'todo-repeat'}
      name="repeat"
      aria-label="Repeat"
      defaultValue={value ?? ''}
      className={compact ? 'bg-background text-xs ml-2 mb-2 p-1 rounded-md border' : fieldClass}
    >
      <option value="">Does not repeat</option>
      {frequencies.map((f) => (
        <option key={f} value={f}>
          {f[0].toUpperCase() + f.slice(1)}
        </option>
      ))}
    </select>
  )
}
