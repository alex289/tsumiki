import { providerNames } from '../lib/connectors'
import { Schedule, readSchedule, changedFields } from './schedule'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { MarkdownTextarea } from './image-upload'
import { useProject } from './projects'
import { priorities, sizes, issueFields } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'

export type Issue = ProjectView['issues'][number]
// Values that were already entered in the quick entry.
export type IssueDraft = Pick<Issue, 'title' | 'priority' | 'assigneeId' | 'dueAt' | 'dueDate'>
export function IssueForm({
  issue: initial,
  close,
  initialStatus,
  draft,
}: {
  issue?: Issue
  draft?: IssueDraft
  initialStatus?: string
  close: () => void
}) {
  const { view, send, account } = useProject()
  const [issue] = useState(initial)
  const source = issue?.external
  const [selected, setSelected] = useState(issue?.labelIds ?? [])
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (!view?.current) return null
  const projectId = view.current.id
  const statusItems = view.statuses.map((s) => ({ value: s.id, label: s.name }))
  const priorityItems = priorities.map((p) => ({ value: p, label: p }))
  const formerAssignee =
    issue?.assigneeId && !account.members.some((m) => m.userId === issue.assigneeId)
      ? [{ value: issue.assigneeId, label: 'Former member' }]
      : []
  const assigneeItems = [
    { value: '', label: source?.assignees.join(', ') || 'Unassigned' },
    ...formerAssignee,
    ...account.members.map((m) => ({ value: m.userId, label: m.name })),
  ]
  const sizeItems = [{ value: '', label: 'None' }, ...sizes.map((s) => ({ value: s, label: s }))]
  const defaultStatus =
    issue?.statusId ?? initialStatus ?? view.statuses.find((s) => s.category === 'Todo')?.id ?? ''

  return (
    <Modal title={issue ? 'Edit ' + issue.key : 'New issue'} onClose={close}>
      <form
        className="grid gap-4 p-5"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const schedule = readSchedule(data, account.timeZone)
          if (!schedule) return setError('Check the due date and reminders.')
          const parsed = issueFields.safeParse({
            ...schedule,
            ...(source?.sourceDueAt ? { dueDate: issue?.dueDate, dueAt: issue?.dueAt } : {}),
            title: source ? issue?.title : data.get('title'),
            body: source ? issue?.body : data.get('body'),
            priority: data.get('priority'),
            effort: data.get('effort') || null,
            statusId: source ? issue?.statusId : data.get('statusId'),
            assigneeId: source?.assignees.length
              ? issue?.assigneeId
              : data.get('assigneeId') || null,
            labelIds: selected,
          })
          if (!parsed.success) return setError('Enter an issue title and check the fields.')
          setPending(true)
          try {
            const fields = parsed.data
            if (issue) {
              // A live update may have changed other fields since the dialog opened.
              const changed = changedFields(issue, fields, data)
              if (Object.keys(changed).length)
                await send({ action: 'update', issueId: issue.id, projectId, fields: changed })
            } else {
              await send({ action: 'issue', projectId, fields })
            }
            close()
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save issue.')
          } finally {
            setPending(false)
          }
        }}
      >
        {source && (
          <p className="text-sm text-muted-foreground">
            Title, description, status and source labels are managed by{' '}
            {providerNames[source.provider]}.
          </p>
        )}
        <Input
          readOnly={!!source}
          name="title"
          aria-label="Issue title"
          className="font-semibold"
          required
          placeholder="Issue title"
          defaultValue={issue?.title ?? draft?.title}
        />
        <MarkdownTextarea
          name="body"
          readOnly={!!source}
          aria-label="Description"
          defaultValue={issue?.body}
          rows={5}
          className="resize-y p-3 font-mono text-[13px]"
          placeholder="Description in Markdown…"
        />
        <Schedule
          item={issue ?? (draft && { ...draft, reminders: [] })}
          locked={!!source?.sourceDueAt}
        />
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="issue-status">Status</Label>
            <Select
              name="statusId"
              disabled={!!source}
              defaultValue={defaultStatus}
              items={statusItems}
            >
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
              defaultValue={issue?.priority ?? draft?.priority ?? priorities[0]}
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
            <Select
              name="assigneeId"
              disabled={!!source?.assignees.length}
              defaultValue={issue?.assigneeId ?? draft?.assigneeId ?? ''}
              items={assigneeItems}
            >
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
                defaultValue={issue?.effort ?? ''}
              />
            ) : (
              <Select name="effort" defaultValue={issue?.effort ?? ''} items={sizeItems}>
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
          {issue ? 'Save changes' : 'Create issue'}
        </Button>
      </form>
      {adding && (
        <NewLabel
          done={(id) => {
            setAdding(false)
            if (id) setSelected([...selected, id])
          }}
        />
      )}
    </Modal>
  )
}

function NewLabel({ done }: { done: (id?: string) => void }) {
  const { view, send } = useProject()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  return (
    <Modal title="New label" onClose={() => done()}>
      <form
        className="grid gap-4 p-5"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          setPending(true)
          try {
            done(
              await send({
                action: 'label',
                name: String(data.get('name')),
                color: String(data.get('color')),
                projectId: data.has('local') ? view!.current!.id : null,
              }),
            )
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not create label.')
          } finally {
            setPending(false)
          }
        }}
      >
        <div className="flex items-center gap-3">
          <Input
            name="name"
            aria-label="Label name"
            placeholder="Label name"
            maxLength={64}
            required
          />
          <Input
            name="color"
            aria-label="Label color"
            type="color"
            className="size-9 shrink-0 cursor-pointer p-1"
            defaultValue="#0d9488"
          />
        </div>
        <Label className="cursor-pointer font-normal">
          <Checkbox name="local" />
          Only in this project
        </Label>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          Create label
        </Button>
      </form>
    </Modal>
  )
}
