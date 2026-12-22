import { FormerMember } from './issue-badges'
import { RepeatSelect, Schedule, readSchedule, changedFields } from './schedule'
import { useState } from 'react'
import { useProject } from './projects'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Modal, fieldClass } from './ui/modal'
import { priorities, todoFields } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'
export type Todo = ProjectView['todos'][number]

export function TodoForm({ todo: initialTodo, close }: { todo: Todo; close: () => void }) {
  // Compare against the values shown when the form opened, not against later live updates.
  const [todo] = useState(initialTodo)
  const { account, view, send } = useProject()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const labels = view?.labels.filter((l) => !l.projectId) ?? []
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
        <label htmlFor="todo-title">
          Title
          <Input id="todo-title" name="title" defaultValue={todo.title} required />
        </label>
        <Schedule item={todo} />
        <label htmlFor="todo-repeat">
          Repeat
          <RepeatSelect value={todo.recurrence} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label>
            Assignee
            <select className={fieldClass} name="assigneeId" defaultValue={todo.assigneeId ?? ''}>
              <option value="">Unassigned</option>
              <FormerMember id={todo.assigneeId} />
              {account.members.map((m) => (
                <option key={m.id} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select className={fieldClass} name="priority" defaultValue={todo.priority}>
              {priorities.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label htmlFor="todo-effort">
            Effort
            <Input id="todo-effort" name="effort" defaultValue={todo.effort ?? ''} />
          </label>
        </div>
        {labels.length > 0 && (
          <fieldset className="flex flex-wrap gap-3">
            <legend className="mb-1">Workspace labels</legend>
            {labels.map((l) => (
              <label className="flex items-center gap-1" key={l.id}>
                <input
                  type="checkbox"
                  name="label"
                  value={l.id}
                  defaultChecked={todo.labels.some((t) => t.id === l.id)}
                />
                {l.name}
              </label>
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
