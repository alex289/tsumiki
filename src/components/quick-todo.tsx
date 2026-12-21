import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useProject } from './projects'
import { Button } from './ui/button'

export function QuickTodo({ close }: { close?: () => void }) {
  const { send } = useProject()
  const [value, setValue] = useState('')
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
          await send({ action: 'todo', fields: { title } })
          setValue('')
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
        <input
          aria-label="New todo"
          className="min-w-0 flex-1 text-foreground outline-none"
          placeholder="New todo…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          readOnly={pending}
        />
        <Button
          type="submit"
          variant="ghost"
          size="sm"
          className="font-mono text-xs"
          aria-label="Add todo"
          disabled={pending}
        >
          Enter
        </Button>
      </div>
      {error && (
        <p role="alert" className="p-2 text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}
