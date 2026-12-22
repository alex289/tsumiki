import { FormerMember } from './issue-badges'
import { providerNames } from '../lib/connectors'
import { Schedule, readSchedule, changedFields } from './schedule'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { fieldClass, Modal } from './ui/modal'
import { useProject } from './projects'
import { priorities, sizes, issueFields } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'

export type Issue = ProjectView['issues'][number]
export function NewIssue() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button aria-keyshortcuts="c" title="New issue (C)" onClick={() => setOpen(true)}>
        <Plus />
        New issue
      </Button>
      {open && <IssueForm close={() => setOpen(false)} />}
    </>
  )
}
export function IssueForm({
  issue: initial,
  close,
  initialStatus,
}: {
  issue?: Issue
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
  return (
    <Modal title={issue ? 'Edit ' + issue.key : 'New issue'} onClose={close}>
      <form
        className="p-5 grid gap-4"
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
          defaultValue={issue?.title}
        />
        <textarea
          name="body"
          readOnly={!!source}
          aria-label="Description"
          defaultValue={issue?.body}
          rows={5}
          className="p-3 border rounded-md resize-y font-mono text-[13px]"
          placeholder="Description in Markdown…"
        />
        <Schedule item={issue} locked={!!source?.sourceDueAt} />
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1">
            Status
            <select
              className={fieldClass}
              name="statusId"
              disabled={!!source}
              defaultValue={
                issue?.statusId ??
                initialStatus ??
                view.statuses.find((s) => s.category === 'Todo')?.id
              }
            >
              {view.statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Priority
            <select className={fieldClass} name="priority" defaultValue={issue?.priority}>
              {priorities.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Assignee
            <select
              className={fieldClass}
              name="assigneeId"
              disabled={!!source?.assignees.length}
              defaultValue={issue?.assigneeId ?? ''}
            >
              <option value="">{source?.assignees.join(', ') || 'Unassigned'}</option>
              <FormerMember id={issue?.assigneeId} />
              {account.members.map((m) => (
                <option value={m.userId} key={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="effort" className="grid gap-1">
            {view.current.effortMode === 'points' ? 'Story points' : 'T-shirt size'}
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
              <select
                id="effort"
                className={fieldClass}
                name="effort"
                defaultValue={issue?.effort ?? ''}
              >
                <option value="">None</option>
                {sizes.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            )}
          </label>
        </div>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-2">Labels</legend>
          {view.labels.map((l) => (
            <label
              key={l.id}
              className="inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs"
            >
              <input
                type="checkbox"
                checked={selected.includes(l.id)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked ? [...selected, l.id] : selected.filter((id) => id !== l.id),
                  )
                }
              />
              <span className="size-2 rounded-full" style={{ background: l.color }} />
              {l.name}
            </label>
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
        <div className="flex gap-3">
          <Input
            name="name"
            aria-label="Label name"
            placeholder="Label name"
            maxLength={64}
            required
          />
          <input
            name="color"
            aria-label="Label color"
            type="color"
            className="size-8 bg-background"
            defaultValue="#0d9488"
          />
        </div>
        <label className="flex gap-2">
          <input name="local" type="checkbox" />
          Only in this project
        </label>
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
