import { Clock3 } from 'lucide-react'
import { useId, useRef, useState, type RefObject } from 'react'
import { clockTime } from '../lib/reminders'
import { cn } from '../lib/utils'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'

function scrollToSelection(list: HTMLDivElement | null) {
  const item = list?.querySelector('input:checked')?.parentElement
  if (list && item) list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2
}

function TimeColumn({
  label,
  value,
  onChange,
  selected,
}: {
  label: 'Hour' | 'Minute'
  value: string
  onChange: (value: string) => void
  selected?: RefObject<HTMLInputElement | null>
}) {
  const name = useId()
  return (
    <fieldset className="min-w-0">
      <legend className="w-full py-2 text-center text-xs font-medium text-subtle">{label}</legend>
      <div
        className="relative h-44 overflow-y-auto overscroll-contain px-1"
        ref={scrollToSelection}
      >
        {Array.from({ length: label === 'Hour' ? 24 : 60 }, (_, i) => {
          const number = String(i).padStart(2, '0')
          return (
            <label
              key={number}
              className="relative grid h-9 cursor-pointer place-items-center rounded-md tabular-nums hover:bg-accent has-checked:bg-brand has-checked:font-semibold has-checked:text-white has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-foreground"
            >
              <input
                ref={number === value ? selected : undefined}
                className="sr-only"
                type="radio"
                name={name}
                checked={number === value}
                onChange={() => onChange(number)}
              />
              {number}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

export function TimePicker({
  label,
  value: controlled,
  defaultValue = '',
  onChange,
  className,
  disabled,
  ...props
}: {
  label: string
  name: string
  id?: string
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  className?: string
  disabled?: boolean
  required?: boolean
}) {
  const [internal, setInternal] = useState(defaultValue)
  const value = controlled ?? internal
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [hour, minute] = draft.split(':')
  const selected = useRef<HTMLInputElement>(null)
  const valid = clockTime.safeParse(value).success
  function change(next: string) {
    if (controlled === undefined) setInternal(next)
    onChange?.(next)
  }
  function toggle(next: boolean) {
    if (next) setDraft(valid ? value : '09:00')
    setOpen(next)
  }
  function select(next: string) {
    change(next)
    setOpen(false)
  }
  return (
    <Popover open={open} onOpenChange={toggle}>
      <div className={cn('relative min-w-0', className)}>
        <Input
          {...props}
          aria-label={label}
          autoComplete="off"
          disabled={disabled}
          placeholder="HH:MM"
          maxLength={5}
          pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
          title="Enter a 24-hour time (HH:MM)"
          aria-invalid={value.length === 5 && !valid}
          className="pr-9 tabular-nums"
          value={value}
          onChange={(event) => change(event.target.value.replace(/^(\d{2})(\d{2})$/, '$1:$2'))}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              toggle(true)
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
              aria-label={'Pick time for ' + label.toLowerCase()}
              className="absolute top-0.5 right-0.5 text-subtle"
            />
          }
        >
          <Clock3 />
        </PopoverTrigger>
      </div>
      <PopoverContent
        align="end"
        aria-label="Choose time"
        initialFocus={selected}
        className="max-h-(--available-height) w-48 gap-0 overflow-auto p-0"
      >
        <div className="grid grid-cols-2 divide-x pb-1">
          <TimeColumn
            label="Hour"
            value={hour}
            onChange={(h) => setDraft(h + ':' + minute)}
            selected={selected}
          />
          <TimeColumn label="Minute" value={minute} onChange={(m) => setDraft(hour + ':' + m)} />
        </div>
        <div className="flex items-center justify-between border-t p-2">
          {!props.required && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!value}
              onClick={() => select('')}
            >
              Clear
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="ml-auto tabular-nums"
            onClick={() => select(draft)}
          >
            Set {draft}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
