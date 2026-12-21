import { ListFilter } from 'lucide-react'
import { useState } from 'react'
import { Button } from './ui/button'
import { useProject } from './projects'
import { priorities } from '../lib/project'
import type { Issue } from './issue-form'
import { fieldClass } from './ui/modal'

const empty = { status: '', label: '', priority: '', assignee: '' }
type Filters = typeof empty
export function filterIssues(issues: Issue[], f: Filters) {
  return issues.filter(
    (i) =>
      (!f.status || i.statusId === f.status) &&
      (!f.label || i.labelIds.includes(f.label)) &&
      (!f.priority || i.priority === f.priority) &&
      (!f.assignee || (i.assigneeId ?? 'unassigned') === f.assignee),
  )
}
export function useFilters() {
  const { view, account } = useProject()
  const [filters, setFilters] = useState(empty)
  const [open, setOpen] = useState(false)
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
        Filter{count ? ' · ' + count : ''}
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
        <Button variant="ghost" onClick={() => setFilters(empty)}>
          Clear filters
        </Button>
      </div>
    ),
  }
}
