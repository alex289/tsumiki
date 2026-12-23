import type { ReactNode } from 'react'
import { Bell, Repeat2 } from 'lucide-react'
import { useHydrated, useSearch } from '@tanstack/react-router'
import { dueLabel } from '../lib/dates'
import { cn } from '../lib/utils'
import { Avatar, Priority, StatusIcon } from './issue-badges'
import { useItemActions, type Item } from './item-actions'
import { IssueLink, TodoLink } from './issue-link'
import { ProjectTile, useProject } from './projects'
import type { Status } from './issue-badges'
import { Checkbox } from './ui/checkbox'

export function ItemRow({
  item,
  status,
  labels,
  effort,
  overdue,
  today,
  place,
  recurrence,
  reminders,
  open,
}: {
  item: Item
  status?: Status
  labels?: ReactNode
  effort?: string | null
  overdue?: boolean
  today: string
  // Where the item comes from, on lists that mix projects and workspaces.
  place?: string
  recurrence?: string | null
  reminders?: boolean
  // Items of another workspace open there instead of in the side panel.
  open?: () => void
}) {
  const { account } = useProject()
  const { complete, locked, openMenu } = useItemActions()
  const { peek, todo } = useSearch({ from: '__root__' })
  const hydrated = useHydrated()
  const due = dueLabel(item, account.timeZone, today)
  const title = <span className="truncate">{item.title}</span>
  const link = {
    'data-item': item.id,
    'aria-label': (item.key ? item.key + ' ' : '') + item.title,
    className: cn(
      'flex min-w-0 flex-1 items-center self-stretch py-2.5 text-left font-medium outline-none',
      item.completedAt && 'font-normal text-subtle line-through',
    ),
  }
  return (
    <li
      className={cn(
        'flex min-h-10 items-center gap-2 rounded-md px-1.5 hover:bg-muted has-[[data-item]:focus-visible]:bg-accent has-[[data-item]:focus-visible]:ring-2 has-[[data-item]:focus-visible]:ring-brand/60 max-md:min-h-12',
        (peek === item.id || todo === item.id) && 'bg-accent',
      )}
    >
      {item.projectId ? (
        <button
          type="button"
          className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-border disabled:cursor-default"
          aria-label={'Status of ' + item.key + ': ' + status?.name}
          title={locked(item, 'status') ?? status?.name}
          disabled={!hydrated || !!locked(item, 'status')}
          onClick={(e) => openMenu('status', item, e.currentTarget)}
        >
          {status && <StatusIcon status={status} />}
        </button>
      ) : (
        <span className="grid size-7 shrink-0 place-items-center">
          <Checkbox
            aria-label={'Complete ' + item.title}
            title={locked(item)}
            checked={!!item.completedAt}
            disabled={!hydrated || !!locked(item)}
            onCheckedChange={() => void complete(item)}
          />
        </span>
      )}
      {item.priority !== 'None' && <Priority value={item.priority} />}
      {open ? (
        <button type="button" onClick={open} data-away="" {...link}>
          {title}
        </button>
      ) : item.projectId ? (
        <IssueLink projectId={item.projectId} issueId={item.id} {...link}>
          {title}
        </IssueLink>
      ) : (
        <TodoLink id={item.id} {...link}>
          {title}
        </TodoLink>
      )}
      <span className="flex min-w-0 shrink-0 items-center gap-2.5 text-xs text-subtle">
        {labels && <span className="hidden max-w-64 items-center gap-1.5 lg:flex">{labels}</span>}
        {recurrence && (
          <span className="flex items-center gap-1">
            <Repeat2 size={13} aria-hidden />
            <span className="max-sm:sr-only">{recurrence}</span>
          </span>
        )}
        {reminders && <Bell aria-label="Reminder set" size={13} />}
        {effort && <span title="Effort">{effort}</span>}
        {place && (
          <span className="hidden items-center gap-1.5 sm:flex">
            {item.projectId && item.workspaceId === account.active.id && (
              <ProjectTile id={item.projectId} />
            )}
            <span className="max-w-44 truncate">{place}</span>
          </span>
        )}
        {item.key && (
          <span className="font-mono text-muted-foreground max-sm:hidden">{item.key}</span>
        )}
        {due && <span className={cn(overdue && 'font-medium text-destructive')}>{due}</span>}
        {item.assigneeId && item.assigneeId !== account.id && <Avatar id={item.assigneeId} />}
      </span>
    </li>
  )
}

export function ItemGroup({
  title,
  count,
  icon,
  tone,
  collapsed,
  children,
}: {
  title: string
  count: number
  icon?: ReactNode
  tone?: string
  collapsed?: boolean
  children: ReactNode
}) {
  const list = <ul className="grid">{children}</ul>
  if (collapsed)
    return (
      <details className="mt-3">
        <summary className="cursor-pointer rounded-md p-2 text-[13px] font-medium text-subtle hover:bg-muted">
          {title} · {count}
        </summary>
        {list}
      </details>
    )
  return (
    <section className="mt-3 first:mt-0">
      <h2
        className={cn(
          'flex items-center gap-2 p-2 text-[13px] font-medium text-secondary-foreground',
          tone,
        )}
      >
        {icon}
        {title} <span className="font-normal text-muted-foreground">{count}</span>
      </h2>
      {list}
    </section>
  )
}
