import { useNavigate, useSearch } from '@tanstack/react-router'
import { manageView } from '../lib/project-api'
import type { ViewCommand, Filters } from '../lib/views'
import { Input } from './ui/input'
import { Modal } from './ui/modal'
import { ListFilter } from 'lucide-react'
import { useState } from 'react'
import { Button } from './ui/button'
import { useProject } from './projects'
import { priorities } from '../lib/project'
import type { Issue } from './issue-form'
import { fieldClass } from './ui/modal'

const empty: Filters = { status: '', label: '', priority: '', assignee: '' }

export function filterIssues(issues: Issue[], f: Filters) {
  return issues.filter(
    (i) =>
      (!f.status || i.statusId === f.status) &&
      (!f.label || i.labelIds.includes(f.label)) &&
      (!f.priority || i.priority === f.priority) &&
      (!f.assignee || (i.assigneeId ?? 'unassigned') === f.assignee),
  )
}
export function useFilters(mode: 'board' | 'list') {
  const { view, account } = useProject()
  const { saved } = useSearch({ from: '__root__' })
  const navigate = useNavigate()
  const active = view?.views.find((v) => v.id === saved)
  const [custom, setFilters] = useState<Filters>()
  const filters = custom ?? active?.filters ?? empty
  const [open, setOpen] = useState(!!saved)
  const count = Object.values(filters).filter(Boolean).length
  const select = (key: keyof Filters, title: string, options: { id: string; name: string }[]) => (
    <label className="text-xs text-subtle grid gap-1">
      {title}
      <select
        className={fieldClass + ' max-w-48 text-foreground'}
        value={filters[key]}
        onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
      >
        <option value="">All</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  )
  return {
    issues: filterIssues(view?.issues ?? [], filters),
    button: (
      <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ListFilter />
        {active ? 'Filter · ' + active.name : 'Filter'}
        {count ? ' · ' + count : ''}
      </Button>
    ),
    panel: open && (
      <div className="flex items-end gap-3 flex-wrap border-b px-4 py-3 md:px-6">
        {select('status', 'Status', view?.statuses ?? [])}
        {select('label', 'Label', view?.labels ?? [])}
        {select(
          'priority',
          'Priority',
          priorities.map((name) => ({ id: name, name })),
        )}
        {select('assignee', 'Assignee', [
          { id: 'unassigned', name: 'Unassigned' },
          ...account.members.map((m) => ({ id: m.userId, name: m.name })),
        ])}
        <Button
          variant="ghost"
          onClick={() => {
            setFilters(undefined)
            if (saved)
              void navigate({
                to: mode === 'board' ? '/' : '/issues',
                search: { project: view?.current?.id },
              })
          }}
        >
          Clear filters
        </Button>
        <ViewControls mode={mode} filters={filters} reset={() => setFilters(undefined)} />
      </div>
    ),
  }
}
function ViewControls({
  mode,
  filters,
  reset,
}: {
  mode: 'board' | 'list'
  filters: Filters
  reset: () => void
}) {
  const { account, view, reload } = useProject()
  const { saved } = useSearch({ from: '__root__' })
  const active = view?.views.find((v) => v.id === saved)
  const editable = active && (active.userId || view?.canManage)
  const [dialog, setDialog] = useState<'new' | 'edit'>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  if (!view?.current) return null
  const scope = { workspaceId: account.active.id, projectId: view.current.id }
  function apply(id?: string, target = mode) {
    reset()
    void navigate({
      to: target === 'board' ? '/' : '/issues',
      search: { project: scope.projectId, saved: id },
    })
  }
  async function submit(data: ViewCommand) {
    setBusy(true)
    setError('')
    try {
      const result = await manageView({ data })
      if (result.error) return setError(result.error)
      await reload()
      setDialog(undefined)
      apply(data.action === 'save' ? result.id : undefined)
    } catch {
      setError('Could not update this view.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <label className="text-xs text-subtle grid gap-1">
        Saved view
        <select
          value={active?.id ?? ''}
          className={fieldClass + ' max-w-56 text-foreground'}
          onChange={(e) => {
            const item = view.views.find((v) => v.id === e.target.value)
            apply(item?.id, item?.mode)
          }}
        >
          <option value="">All issues</option>
          {view.views.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name} · {row.mode === 'board' ? 'Board' : 'List'}
              {row.userId ? '' : ' · Shared'}
            </option>
          ))}
        </select>
      </label>
      <Button
        variant="outline"
        onClick={() => {
          setError('')
          setDialog('new')
        }}
      >
        Save view
      </Button>
      {editable && (
        <Button
          variant="outline"
          onClick={() => {
            setError('')
            setDialog('edit')
          }}
        >
          Edit view
        </Button>
      )}
      {dialog && (
        <Modal
          title={dialog === 'edit' ? 'Edit view' : 'Save view'}
          onClose={() => setDialog(undefined)}
        >
          <form
            className="grid gap-4 p-5 text-sm"
            onSubmit={(e) => {
              e.preventDefault()
              const form = new FormData(e.currentTarget)
              void submit({
                ...scope,
                action: 'save',
                mode,
                filters,
                name: String(form.get('name')),
                shared: dialog === 'edit' ? !active?.userId : form.has('shared'),
                id: dialog === 'edit' ? active?.id : undefined,
              })
            }}
          >
            <label htmlFor="view-name">
              View name
              <Input
                id="view-name"
                name="name"
                required
                maxLength={96}
                defaultValue={dialog === 'edit' ? active?.name : ''}
              />
            </label>
            <p className="text-subtle">Save the current {mode} and filters.</p>
            {view.canManage && !account.active.personalOwnerId && dialog === 'new' && (
              <label className="flex items-center gap-2">
                <input type="checkbox" name="shared" />
                Share with workspace
              </label>
            )}
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              {dialog === 'edit' && active && (
                <Button
                  type="button"
                  disabled={busy}
                  variant="outline"
                  onClick={() => {
                    if (window.confirm('Delete this saved view?'))
                      void submit({ ...scope, action: 'delete', id: active.id })
                  }}
                >
                  Delete view
                </Button>
              )}
              <Button type="submit" className="ml-auto" disabled={busy}>
                {dialog === 'edit' ? 'Save changes' : 'Create view'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
