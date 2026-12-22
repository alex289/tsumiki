import { RepeatSelect } from './schedule'
import { todoFields } from '../lib/project'
import { useHydrated } from '@tanstack/react-router'
import { useState, useRef, useEffect } from 'react'
import { quickDate } from '../lib/quick-date'
import { dueLabel } from '../lib/dates'
import { Plus, CalendarDays, X } from 'lucide-react'
import { useProject } from './projects'
import { Button } from './ui/button'
import { Input } from './ui/input'

export function QuickTodo({ close }: { close?: () => void }) {
  const { send, account } = useProject()
  const hydrated = useHydrated()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (close) input.current?.focus()
  }, [close])
  const [value, setValue] = useState('')
  const [ignore, setIgnore] = useState(false)
  const parsed = ignore ? null : quickDate(value, account.timeZone)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  return (
    <form
      className="rounded-xl border shadow-xs focus-within:ring-2 focus-within:ring-ring/40"
      onSubmit={async (e) => {
        e.preventDefault()
        const title = value.trim()
        if (!title || pending) return
        setPending(true)
        setError('')
        try {
          const recurrence = new FormData(e.currentTarget).get('repeat')
          await send({
            action: 'todo',
            fields: parsed
              ? { ...parsed, recurrence: todoFields.shape.recurrence.parse(recurrence || null) }
              : { title },
          })
          setValue('')
          setIgnore(false)
          close?.()
        } catch {
          setError('Could not create todo. Try again.')
        } finally {
          setPending(false)
        }
      }}
    >
      <div className="flex items-center gap-3 px-3 py-2 text-subtle">
        <Plus size={16} />
        <Input
          ref={input}
          aria-label="New todo"
          className="h-auto border-0 bg-transparent px-0 py-0 text-foreground shadow-none focus-visible:ring-0 dark:bg-transparent"
          placeholder="New todo… e.g. Review release notes tomorrow at 9am"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setIgnore(false)
          }}
          readOnly={pending}
          disabled={!hydrated}
        />
        <Button
          type="submit"
          variant="ghost"
          size="sm"
          className="font-mono text-xs"
          aria-label="Add todo"
          disabled={!hydrated || pending}
        >
          Enter
        </Button>
      </div>
      {parsed && (
        <Button
          type="button"
          className="mb-2 ml-3"
          size="sm"
          variant="secondary"
          onClick={() => setIgnore(true)}
          aria-label="Keep date in title"
        >
          <CalendarDays />
          {dueLabel(parsed, account.timeZone)}
          <X />
        </Button>
      )}
      {parsed && <RepeatSelect compact />}
      {error && (
        <p role="alert" className="p-2 text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}
