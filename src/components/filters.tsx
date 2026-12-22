import { useNavigate, useSearch } from '@tanstack/react-router'
import { manageView } from '../lib/project-api'
import type { ViewCommand, Filters } from '../lib/views'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { ListFilter } from 'lucide-react'
import { useState } from 'react'
import { Button } from './ui/button'
import { useProject } from './projects'
import { priorities } from '../lib/project'
import type { Issue } from './issue-form'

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
  const select = (key: keyof Filters, title: string, options: { id: string; name: string }[]) => {
    const items = [
      { value: '', label: 'All' },
      ...options.map((o) => ({ value: o.id, label: o.name })),
    ]
    const id = 'filter-' + key
    return (
      <div className="grid gap-1">
        <Label htmlFor={id} className="text-xs font-normal text-subtle">
          {title}
        </Label>
        <Select
          value={filters[key]}
          items={items}
          onValueChange={(value) => setFilters({ ...filters, [key]: value ?? '' })}
        >
          <SelectTrigger id={id} className="min-w-32 max-w-48 bg-background text-foreground">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    )
  }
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
      <div className="flex flex-wrap items-end gap-3 border-b px-4 py-3 md:px-6">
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
  const viewItems = [
    { value: '', label: 'All issues' },
    ...view.views.map((row) => ({
      value: row.id,
      label:
        row.name +
        ' · ' +
        (row.mode === 'board' ? 'Board' : 'List') +
        (row.userId ? '' : ' · Shared'),
    })),
  ]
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
      <div className="grid gap-1">
        <Label htmlFor="saved-view" className="text-xs font-normal text-subtle">
          Saved view
        </Label>
        <Select
          value={active?.id ?? ''}
          items={viewItems}
          onValueChange={(value) => {
            const item = view.views.find((v) => v.id === value)
            apply(item?.id, item?.mode)
          }}
        >
          <SelectTrigger
            id="saved-view"
            className="min-w-36 max-w-56 bg-background text-foreground"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {viewItems.map((row) => (
              <SelectItem key={row.value} value={row.value}>
                {row.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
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
            <div className="grid gap-1.5">
              <Label htmlFor="view-name">View name</Label>
              <Input
                id="view-name"
                name="name"
                required
                maxLength={96}
                defaultValue={dialog === 'edit' ? active?.name : ''}
              />
            </div>
            <p className="text-subtle">Save the current {mode} and filters.</p>
            {view.canManage && !account.active.personalOwnerId && dialog === 'new' && (
              <Label className="cursor-pointer font-normal">
                <Checkbox name="shared" />
                Share with workspace
              </Label>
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
