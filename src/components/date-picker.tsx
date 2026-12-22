import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { z } from 'zod'
import { instant, local } from '../lib/dates'
import { Button } from './ui/button'
import { Calendar } from './ui/calendar'
import { Input } from './ui/input'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'

const isoDate = z.iso.date()
export function DatePicker({
  value,
  onChange,
  zone,
  label,
  disabled,
  ...props
}: {
  value: string
  onChange: (value: string) => void
  zone: string
  label: string
  disabled?: boolean
  required?: boolean
  id?: string
  name: string
}) {
  const [open, setOpen] = useState(false)
  const valid = isoDate.safeParse(value).success
  function select(date: string) {
    onChange(date)
    setOpen(false)
  }
  // Noon keeps a date-only value on its calendar day across midnight DST changes.
  const selected = open && valid ? instant(value, '12:00', zone) : undefined
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative min-w-0">
        <Input
          {...props}
          aria-label={label}
          autoComplete="off"
          disabled={disabled}
          placeholder="YYYY-MM-DD"
          maxLength={10}
          pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}"
          aria-invalid={value.length === 10 && !valid}
          className="pr-9 tabular-nums"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setOpen(true)
            }
          }}
        />
        <PopoverTrigger
          disabled={disabled}
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={'Open calendar for ' + label.toLowerCase()}
              className="absolute top-0.5 right-0.5 text-subtle"
            />
          }
        >
          <CalendarDays />
        </PopoverTrigger>
      </div>
      <PopoverContent
        align="end"
        aria-label={label + ' calendar'}
        className="max-h-(--available-height) w-auto gap-0 overflow-auto p-0"
      >
        <Calendar
          mode="single"
          // The user opened the calendar. Focus its selected day for arrow-key navigation.
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          required
          timeZone={zone}
          defaultMonth={selected}
          selected={selected}
          onSelect={(date) => select(local(date, zone).toPlainDate().toString())}
        />
        <div className="flex items-center justify-between border-t p-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => select(local(new Date(), zone).toPlainDate().toString())}
          >
            Today
          </Button>
          {!props.required && (
            <Button variant="ghost" size="sm" disabled={!value} onClick={() => select('')}>
              Clear
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
