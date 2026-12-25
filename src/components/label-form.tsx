import { useState } from 'react'
import { cn } from '../lib/utils'
import { useProject } from './projects'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'

export type NewLabel = { id: string; name: string; color: string }

// Creates a label for the workspace, or for one project when the item belongs to one.
export function LabelForm({
  projectId,
  done,
  cancel,
  className,
}: {
  projectId: string | null
  done: (label: NewLabel) => void
  cancel?: () => void
  className?: string
}) {
  const { send } = useProject()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  return (
    <form
      className={cn('grid gap-3', className)}
      onSubmit={async (e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const name = String(data.get('name')).trim()
        const color = String(data.get('color'))
        setPending(true)
        setError('')
        try {
          const id = await send({
            action: 'label',
            name,
            color,
            projectId: data.has('local') ? projectId : null,
          })
          done({ id, name, color })
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not create label.')
          setPending(false)
        }
      }}
    >
      <div className="flex items-center gap-2">
        <Input
          name="name"
          aria-label="Label name"
          placeholder="Label name"
          maxLength={64}
          required
          // Opened by the user to type a name.
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
        />
        <Input
          name="color"
          aria-label="Label color"
          type="color"
          className="size-9 shrink-0 cursor-pointer p-1"
          defaultValue="#0d9488"
        />
      </div>
      {projectId && (
        <Label className="cursor-pointer font-normal">
          <Checkbox name="local" />
          Only in this project
        </Label>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {cancel && (
          <Button type="button" variant="ghost" onClick={cancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={pending}>
          Create label
        </Button>
      </div>
    </form>
  )
}
