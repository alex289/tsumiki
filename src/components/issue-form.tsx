import { Schedule, readSchedule } from './schedule'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { MarkdownTextarea } from './image-upload'
import { LabelForm } from './label-form'
import { useProject } from './projects'
import { priorities, sizes, issueFields } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'

export type Issue = ProjectView['issues'][number]
// Values that were already entered in the quick entry.
export type IssueDraft = Pick<Issue, 'title' | 'priority' | 'assigneeId' | 'dueAt' | 'dueDate'>
// Creates an issue with all fields. Existing issues are edited in place.
export function IssueForm({
  close,
  initialStatus,
  draft,
}: {
  draft?: IssueDraft
  initialStatus?: string
  close: () => void
}) {
  const { view, send, account } = useProject()
  const [selected, setSelected] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (!view?.current) return null
  const projectId = view.current.id
  const statusItems = view.statuses.map((s) => ({ value: s.id, label: s.name }))
  const priorityItems = priorities.map((p) => ({ value: p, label: p }))
  const assigneeItems = [
    { value: '', label: 'Unassigned' },
    ...account.members.map((m) => ({ value: m.userId, label: m.name })),
  ]
  const sizeItems = [{ value: '', label: 'None' }, ...sizes.map((s) => ({ value: s, label: s }))]
  const defaultStatus = initialStatus ?? view.statuses.find((s) => s.category === 'Todo')?.id ?? ''

  return (
    <Modal title="New issue" onClose={close}>
      <form
        className="grid gap-4 p-5"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const schedule = readSchedule(data, account.timeZone)
          if (!schedule) return setError('Check the due date and reminders.')
          const parsed = issueFields.safeParse({
            ...schedule,
            title: data.get('title'),
            body: data.get('body'),
            priority: data.get('priority'),
            effort: data.get('effort') || null,
            statusId: data.get('statusId'),
            assigneeId: data.get('assigneeId') || null,
            labelIds: selected,
          })
          if (!parsed.success) return setError('Enter an issue title and check the fields.')
          setPending(true)
          try {
            await send({ action: 'issue', projectId, fields: parsed.data })
            close()
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save issue.')
          } finally {
            setPending(false)
          }
        }}
      >
        <Input
          name="title"
          aria-label="Issue title"
          className="font-semibold"
          required
          placeholder="Issue title"
          defaultValue={draft?.title}
        />
        <MarkdownTextarea
          name="body"
          aria-label="Description"
          rows={5}
          className="resize-y p-3 font-mono text-[13px]"
          placeholder="Description in Markdown…"
        />
        <Schedule item={draft && { ...draft, reminders: [] }} />
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="issue-status">Status</Label>
            <Select name="statusId" defaultValue={defaultStatus} items={statusItems}>
              <SelectTrigger id="issue-status" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {statusItems.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="issue-priority">Priority</Label>
            <Select
              name="priority"
              defaultValue={draft?.priority ?? priorities[0]}
              items={priorityItems}
            >
              <SelectTrigger id="issue-priority" className="w-full">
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
            <Label htmlFor="issue-assignee">Assignee</Label>
            <Select name="assigneeId" defaultValue={draft?.assigneeId ?? ''} items={assigneeItems}>
              <SelectTrigger id="issue-assignee" className="w-full">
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
            <Label htmlFor="effort">
              {view.current.effortMode === 'points' ? 'Story points' : 'T-shirt size'}
            </Label>
            {view.current.effortMode === 'points' ? (
              <Input
                id="effort"
                type="number"
                step="any"
                min={0}
                name="effort"
                placeholder="None"
                defaultValue=""
              />
            ) : (
              <Select name="effort" defaultValue="" items={sizeItems}>
                <SelectTrigger id="effort" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sizeItems.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-2 text-sm font-medium">Labels</legend>
          {view.labels.map((l) => (
            <Label
              key={l.id}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-normal"
            >
              <Checkbox
                checked={selected.includes(l.id)}
                onCheckedChange={(checked) =>
                  setSelected(checked ? [...selected, l.id] : selected.filter((id) => id !== l.id))
                }
              />
              <span className="size-2 rounded-full" style={{ background: l.color }} />
              {l.name}
            </Label>
          ))}
          <Button type="button" size="xs" variant="outline" onClick={() => setAdding(true)}>
            <Plus />
            New label
          </Button>
        </fieldset>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button className="justify-self-end" type="submit" disabled={pending}>
          Create issue
        </Button>
      </form>
      {adding && (
        <Modal title="New label" onClose={() => setAdding(false)}>
          <div className="p-5">
            <LabelForm
              projectId={projectId}
              done={({ id }) => {
                setAdding(false)
                setSelected([...selected, id])
              }}
            />
          </div>
        </Modal>
      )}
    </Modal>
  )
}
