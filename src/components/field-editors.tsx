import { Plus } from 'lucide-react'
import { useState } from 'react'
import { todoFields } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'
import type { Changes, Item } from './item-actions'
import { LabelForm, type NewLabel } from './label-form'
import { useProject } from './projects'
import { changedFields, readSchedule, RepeatSelect, Schedule } from './schedule'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { PopoverTitle } from './ui/popover'

type EditorProps = {
  item: Item
  // Resolves to false when the change could not be saved, so the entered values stay visible.
  save: (fields: Changes) => Promise<boolean>
  close: () => void
}

export function ScheduleEditor({ item, locked, save, close }: EditorProps & { locked: boolean }) {
  const { account } = useProject()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const schedule = readSchedule(data, account.timeZone)
        const parsed = todoFields.safeParse({
          ...schedule,
          ...(locked ? { dueAt: item.dueAt, dueDate: item.dueDate } : {}),
          ...(item.projectId ? {} : { recurrence: data.get('repeat') || null }),
        })
        if (!schedule || !parsed.success) return setError('Check the due date and reminders.')
        setError('')
        // The item is the one from when the editor opened, so later live updates are kept.
        const fields: Changes = changedFields(item, parsed.data, data)
        setPending(true)
        if (!Object.keys(fields).length || (await save(fields))) close()
        else setPending(false)
      }}
    >
      <PopoverTitle>Due date and reminders</PopoverTitle>
      <Schedule item={item} locked={locked} />
      {!item.projectId && (
        <div className="grid gap-1.5">
          <Label htmlFor="todo-repeat">Repeat</Label>
          <RepeatSelect value={item.recurrence} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          Save
        </Button>
      </div>
    </form>
  )
}

export function EffortEditor({ item, save, close }: EditorProps) {
  const [pending, setPending] = useState(false)
  const name = item.projectId ? 'Story points' : 'Effort'
  return (
    <form
      className="grid gap-2"
      onSubmit={async (e) => {
        e.preventDefault()
        const effort = String(new FormData(e.currentTarget).get('effort')).trim() || null
        setPending(true)
        if (effort === (item.effort ?? null) || (await save({ effort }))) close()
        else setPending(false)
      }}
    >
      <PopoverTitle>{name}</PopoverTitle>
      <div className="flex gap-2">
        <Input
          name="effort"
          aria-label={name}
          placeholder="None"
          defaultValue={item.effort ?? ''}
          {...(item.projectId ? { type: 'number', step: 'any', min: 0 } : {})}
        />
        <Button type="submit" className="h-9" disabled={pending}>
          Set
        </Button>
      </div>
    </form>
  )
}

// The selection is saved in one step when the popover closes.
export function LabelEditor({
  item,
  labels,
  selected,
  onChange,
}: {
  item: Item
  labels: ProjectView['labels']
  selected: string[]
  onChange: (ids: string[]) => void
}) {
  const [creating, setCreating] = useState(false)
  // New labels appear at once, before the next reload delivers them.
  const [created, setCreated] = useState<NewLabel[]>([])
  const options = [...labels, ...created.filter((c) => !labels.some((l) => l.id === c.id))]
  return (
    <>
      <PopoverTitle className="px-1.5">Labels</PopoverTitle>
      {options.length > 0 && (
        <div className="-mx-1 grid max-h-64 overflow-y-auto px-1">
          {options.map((label) => (
            <Label
              key={label.id}
              className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-1.5 font-normal hover:bg-accent md:min-h-8"
            >
              <Checkbox
                checked={selected.includes(label.id)}
                onCheckedChange={(checked) =>
                  onChange(
                    checked ? [...selected, label.id] : selected.filter((id) => id !== label.id),
                  )
                }
              />
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-full"
                style={{ background: label.color }}
              />
              <span className="min-w-0 wrap-anywhere">{label.name}</span>
            </Label>
          ))}
        </div>
      )}
      <div className="border-t pt-2.5">
        {creating ? (
          <LabelForm
            className="px-1.5 pb-1"
            projectId={item.projectId}
            cancel={() => setCreating(false)}
            done={(label) => {
              setCreating(false)
              setCreated([...created, label])
              onChange([...selected, label.id])
            }}
          />
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start px-1.5"
            onClick={() => setCreating(true)}
          >
            <Plus />
            New label
          </Button>
        )}
      </div>
    </>
  )
}
