import { Link, useNavigate, useSearch } from '@tanstack/react-router'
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
import { PinButton } from './pin-button'
import { useProject } from './projects'
import { priorities } from '../lib/project'
import { isSnoozed } from '../lib/snooze'
import type { Issue } from './issue-form'
import { useNow } from './use-now'

const empty: Filters = { status: '', label: '', priority: '', assignee: '', snoozed: '' }

export function filterIssues(issues: Issue[], f: Filters, now = new Date()) {
  return issues.filter((i) => {
    const snoozed = isSnoozed(i, now)
    if (f.snoozed === 'only' && !snoozed) return false
    if (!f.snoozed && snoozed) return false
    return (
      (!f.status || i.statusId === f.status) &&
      (!f.label || i.labelIds.includes(f.label)) &&
      (!f.priority || i.priority === f.priority) &&
      (!f.assignee || (i.assigneeId ?? 'unassigned') === f.assignee)
    )
  })
}
const presets = [
  { id: 'mine', name: 'Assigned to me' },
  { id: 'unassigned', name: 'Unassigned' },
] as const

const viewTab =
  'inline-flex h-8 shrink-0 items-center rounded-md px-2.5 text-[13px] whitespace-nowrap text-subtle hover:bg-muted hover:text-foreground aria-[current=page]:bg-brand/10 aria-[current=page]:font-medium aria-[current=page]:text-agent'

export function useFilters(mode: 'board' | 'list') {
  const { view, account } = useProject()
  const now = useNow()
  const { saved, project } = useSearch({ from: '__root__' })
  const active = view?.views.find((v) => v.id === saved)
  const preset =
    saved === 'mine'
      ? { ...empty, assignee: account.id }
      : saved === 'unassigned'
        ? { ...empty, assignee: 'unassigned' }
        : saved === 'snoozed'
          ? { ...empty, snoozed: 'only' as const }
          : undefined
  // Changed filters belong to the view they started from.
  const [custom, setCustom] = useState<{ saved?: string; filters: Filters }>()
  const filters: Filters = {
    ...empty,
    ...((custom && custom.saved === saved ? custom.filters : undefined) ??
      active?.filters ??
      preset),
  }
  const setFilters = (next?: Filters) => setCustom(next && { saved, filters: next })
  const [open, setOpen] = useState(false)
  const count = Object.values(filters).filter(Boolean).length
  const snoozedCount = (view?.issues ?? []).filter((i) => isSnoozed(i, now)).length
  const select = (
    key: keyof Filters,
    title: string,
    options: { id: string; name: string }[],
    allLabel = 'All',
  ) => {
    const items = [
      { value: '', label: allLabel },
      ...options.map((o) => ({ value: o.id, label: o.name })),
    ]
    const id = 'filter-' + key
    return (
      <div className="grid gap-1">
        <Label htmlFor={id} className="text-xs font-normal text-subtle">
          {title}
        </Label>
        <Select
          value={filters[key] ?? ''}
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
    issues: filterIssues(view?.issues ?? [], filters, now),
    snoozedCount,
    views: (
      <div className="flex items-center gap-1">
        <nav
          aria-label="Views"
          className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto [scrollbar-width:none]"
        >
          {[
            { id: undefined, name: 'All issues' },
            ...presets,
            { id: 'snoozed', name: snoozedCount ? 'Snoozed · ' + snoozedCount : 'Snoozed' },
            ...(view?.views ?? []),
          ].map((v) => (
            <Link
              key={v.id ?? 'all'}
              to={'mode' in v ? (v.mode === 'board' ? '/board' : '/issues') : '.'}
              search={{ project, saved: v.id }}
              activeOptions={{ includeSearch: true, explicitUndefined: true }}
              aria-current={
                (active?.id ?? (preset ? saved : undefined)) === v.id ? 'page' : undefined
              }
              className={viewTab}
              onClick={() => setCustom(undefined)}
            >
              {v.name}
            </Link>
          ))}
        </nav>
        {active && <PinButton kind="view" targetId={active.id} />}
      </div>
    ),
    toggle: (
      <Button
        variant={count ? 'secondary' : 'outline'}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ListFilter />
        <span className="max-sm:sr-only">Filter</span>
        {!!count && <span>· {count}</span>}
      </Button>
    ),
    panel: open && (
      <div className="flex flex-wrap items-end gap-3 border-b bg-muted/50 px-4 py-2.5 md:px-5">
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
        {select(
          'snoozed',
          'Snoozed',
          [
            { id: 'all', name: 'Include snoozed' },
            { id: 'only', name: 'Snoozed only' },
          ],
          'Hide snoozed',
        )}
        <Button variant="ghost" disabled={!count} onClick={() => setFilters({ ...empty })}>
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
  function apply(id?: string) {
    reset()
    void navigate({
      to: mode === 'board' ? '/board' : '/issues',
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
