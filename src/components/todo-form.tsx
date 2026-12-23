import { RepeatSelect, Schedule, readSchedule, changedFields } from './schedule'
import { useState } from 'react'
import { useProject } from './projects'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { priorities, todoFields } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'
export type Todo = Pick<
  ProjectView['todos'][number],
  | 'id'
  | 'title'
  | 'priority'
  | 'effort'
  | 'assigneeId'
  | 'labels'
  | 'recurrence'
  | 'reminders'
  | 'dueAt'
  | 'dueDate'
>

const priorityItems = priorities.map((p) => ({ value: p, label: p }))

export function TodoForm({ todo: initialTodo, close }: { todo: Todo; close: () => void }) {
  // Compare against the values shown when the form opened, not against later live updates.
  const [todo] = useState(initialTodo)
  const { account, view, send } = useProject()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const labels = view?.labels.filter((l) => !l.projectId) ?? []
  const formerAssignee =
    todo.assigneeId && !account.members.some((m) => m.userId === todo.assigneeId)
      ? [{ value: todo.assigneeId, label: 'Former member' }]
      : []
  const assigneeItems = [
    { value: '', label: 'Unassigned' },
    ...formerAssignee,
    ...account.members.map((m) => ({ value: m.userId, label: m.name })),
  ]
  return (
    <Modal title="Edit todo" onClose={close}>
      <form
        className="grid gap-4 p-5"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const schedule = readSchedule(data, account.timeZone)
          if (!schedule) return setError('Check the due date and reminders.')
          const parsed = todoFields.safeParse({
            ...schedule,
            recurrence: data.get('repeat') || null,
            title: data.get('title'),
            assigneeId: data.get('assigneeId') || null,
            priority: data.get('priority'),
            effort: data.get('effort') || null,
            labelIds: data.getAll('label'),
          })
          if (!parsed.success) return setError('Check the title and due date.')
          const initial = { ...todo, labelIds: todo.labels.map((l) => l.id) }
          const fields = changedFields(initial, parsed.data, data)
          setPending(true)
          try {
            if (Object.keys(fields).length)
              await send({ action: 'editTodo', issueId: todo.id, fields })
            close()
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save todo.')
          } finally {
            setPending(false)
          }
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="todo-title">Title</Label>
          <Input id="todo-title" name="title" defaultValue={todo.title} required />
        </div>
        <Schedule item={todo} />
        <div className="grid gap-1.5">
          <Label htmlFor="todo-repeat">Repeat</Label>
          <RepeatSelect value={todo.recurrence} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="todo-assignee">Assignee</Label>
            <Select name="assigneeId" defaultValue={todo.assigneeId ?? ''} items={assigneeItems}>
              <SelectTrigger id="todo-assignee" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {assigneeItems.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="todo-priority">Priority</Label>
            <Select name="priority" defaultValue={todo.priority} items={priorityItems}>
              <SelectTrigger id="todo-priority" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {priorityItems.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="todo-effort">Effort</Label>
            <Input id="todo-effort" name="effort" defaultValue={todo.effort ?? ''} />
          </div>
        </div>
        {labels.length > 0 && (
          <fieldset className="flex flex-wrap gap-3">
            <legend className="mb-1.5 text-sm font-medium">Workspace labels</legend>
            {labels.map((l) => (
              <Label className="cursor-pointer font-normal" key={l.id}>
                <Checkbox
                  name="label"
                  value={l.id}
                  defaultChecked={todo.labels.some((t) => t.id === l.id)}
                />
                {l.name}
              </Label>
            ))}
          </fieldset>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button className="justify-self-end" type="submit" disabled={pending}>
          Save todo
        </Button>
      </form>
    </Modal>
  )
}
