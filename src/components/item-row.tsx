import type { ReactNode } from 'react'
import { Bell, Repeat2 } from 'lucide-react'
import { useHydrated, useSearch } from '@tanstack/react-router'
import { dueLabel } from '../lib/dates'
import { cn } from '../lib/utils'
import { Avatar, Priority, StatusIcon } from './issue-badges'
import { useItemActions, type Field, type Item } from './item-actions'
import { IssueLink, TodoLink } from './issue-link'
import { ProjectTile, useProject } from './projects'
import type { Status } from './issue-badges'
import { Checkbox } from './ui/checkbox'

// A value in a row that opens the menu of its field.
function Cell({
  item,
  field,
  label,
  value,
  className,
  children,
}: {
  item: Item
  field: Field
  label: string
  // What a screen reader hears instead of the icon.
  value: string
  className?: string
  children: ReactNode
}) {
  const { locked, openMenu } = useItemActions()
  const hydrated = useHydrated()
  const reason = locked(item, field)
  return (
    <button
      type="button"
      // The keyboard has a shortcut for every field, so a row stays a single stop.
      tabIndex={-1}
      aria-label={label + ' of ' + (item.key ?? item.title) + ': ' + value}
      title={reason ?? label}
      disabled={!hydrated || !!reason}
      className={cn(
        // On touch screens the target is higher than what is visible.
        'relative h-7 rounded-md px-1 enabled:hover:bg-border disabled:cursor-default pointer-coarse:before:absolute pointer-coarse:before:-inset-x-1 pointer-coarse:before:-inset-y-2',
        // An empty value only shows up where a mouse can find it.
        'pointer-fine:empty:after:text-muted-foreground pointer-fine:empty:after:opacity-0 pointer-fine:empty:after:content-["+"] pointer-fine:empty:hover:after:opacity-100',
        className,
      )}
      onClick={(e) => openMenu(field, item, e.currentTarget)}
    >
      {children}
    </button>
  )
}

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
  everyone,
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
  // On the list of a project: the key leads the row, and the assignee is shown even if it is you.
  everyone?: boolean
  // Items of another workspace open there instead of in the side panel.
  open?: () => void
}) {
  const { account } = useProject()
  const { complete, locked, openMenu } = useItemActions()
  const { peek, todo } = useSearch({ from: '__root__' })
  const hydrated = useHydrated()
  const due = dueLabel(item, account.timeZone, today)
  const tile = !!item.projectId && item.workspaceId === account.active.id
  // Labels follow the title, so everything to their right can line up in columns.
  const title = (
    <>
      <span className={cn('truncate', item.completedAt && 'text-subtle line-through')}>
        {item.title}
      </span>
      {labels && (
        <span className="hidden max-w-64 min-w-0 shrink-0 items-center gap-1.5 @2xl:flex">
          {labels}
        </span>
      )}
    </>
  )
  const link = {
    'data-item': item.id,
    'aria-label': (item.key ? item.key + ' ' : '') + item.title,
    className: cn(
      'flex min-w-0 flex-1 items-center gap-2.5 self-stretch scroll-mt-10 scroll-mb-2 py-1.5 text-left font-medium outline-none',
      item.completedAt && 'font-normal',
    ),
  }
  return (
    <li
      className={cn(
        'flex min-h-9 items-center gap-2 pr-3.5 pl-2 transition-colors last:rounded-b-xl md:pointer-coarse:min-h-11 hover:bg-foreground/3 has-[[data-item]:focus-visible]:bg-foreground/5 has-[[data-item]:focus-visible]:ring-2 has-[[data-item]:focus-visible]:ring-brand/60 has-[[data-item]:focus-visible]:ring-inset max-md:min-h-12 max-md:pr-3 max-md:pl-1.5',
        (peek === item.id || todo === item.id) && 'bg-brand/8 hover:bg-brand/8',
      )}
    >
      {item.projectId ? (
        <button
          type="button"
          className="relative grid size-7 shrink-0 place-items-center rounded-md hover:bg-border disabled:cursor-default pointer-coarse:before:absolute pointer-coarse:before:-inset-2"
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
      <Cell
        item={item}
        field="priority"
        label="Priority"
        value={item.priority}
        className="-mx-1 grid w-5.5 shrink-0 place-items-center"
      >
        {item.priority !== 'None' && <Priority value={item.priority} />}
      </Cell>
      {everyone && (
        <span className="hidden min-w-14 shrink-0 font-mono text-xs text-muted-foreground @xl:inline">
          {item.key}
        </span>
      )}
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
        {recurrence && (
          <span className="flex items-center gap-1">
            <Repeat2 size={13} aria-hidden />
            <span className="max-sm:sr-only">{recurrence}</span>
          </span>
        )}
        {reminders && <Bell aria-label="Reminder set" size={13} />}
        {effort !== undefined && (
          <span title="Effort" className="hidden text-right tabular-nums @xl:inline @xl:min-w-6">
            {effort}
          </span>
        )}
        {!everyone && (
          <span title={place} className="hidden min-w-5 items-center gap-1.5 @xl:flex @4xl:w-28">
            {tile && <ProjectTile id={item.projectId!} />}
            <span className={cn('max-w-24 truncate', tile && '@max-4xl:sr-only')}>{place}</span>
          </span>
        )}
        {!everyone && (
          <span className="hidden min-w-16 font-mono text-muted-foreground @xl:inline">
            {item.key}
          </span>
        )}
        <Cell
          item={item}
          field="due"
          label="Due date"
          value={due || 'None'}
          className={cn(
            '-mx-1 text-right whitespace-nowrap tabular-nums empty:max-md:hidden @xl:min-w-22',
            overdue && 'font-medium text-destructive',
          )}
        >
          {due}
        </Cell>
        {everyone ? (
          <Cell
            item={item}
            field="assignee"
            label="Assignee"
            value={account.members.find((m) => m.userId === item.assigneeId)?.name ?? 'Unassigned'}
            className="-mx-1 grid place-items-center empty:max-md:hidden @xl:w-7.5"
          >
            {item.assigneeId && <Avatar id={item.assigneeId} />}
          </Cell>
        ) : (
          item.assigneeId !== account.id && <Avatar id={item.assigneeId} />
        )}
      </span>
    </li>
  )
}

// Lists sit in cards on the page background, one card per group.
export const group = '@container min-w-0 rounded-xl border bg-card shadow-xs'

export function GroupTitle({
  count,
  tone,
  children,
}: {
  count: number
  tone?: string
  children: ReactNode
}) {
  return (
    <h2
      className={cn(
        'sticky top-0 z-1 flex items-center gap-2 rounded-t-xl bg-card px-4 py-2 text-[13px] font-medium max-md:px-3.5',
        tone,
      )}
    >
      {children} <span className="font-normal text-muted-foreground tabular-nums">{count}</span>
    </h2>
  )
}

// Two lists side by side as soon as each of them has room for full rows.
export function Columns({ children }: { children: ReactNode[][] }) {
  const columns = children.filter((column) => column.some(Boolean))
  return (
    <div
      className={cn(
        'grid grid-cols-1 items-start gap-3',
        columns.length > 1 && '@min-[76rem]/page:grid-cols-2',
      )}
    >
      {columns.map((column, i) => (
        <div key={i} className="grid grid-cols-1 gap-3">
          {column}
        </div>
      ))}
    </div>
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
  const list = <ul className="grid grid-cols-1 divide-y border-t">{children}</ul>
  if (collapsed)
    return (
      <details data-group={title} className={group}>
        <summary className="cursor-pointer rounded-xl px-4 py-2 text-[13px] font-medium text-subtle transition-colors hover:bg-foreground/3 max-md:px-3.5">
          {title} · {count}
        </summary>
        {list}
      </details>
    )
  return (
    <section data-group={title} className={group}>
      <GroupTitle tone={tone} count={count}>
        {icon}
        {title}
      </GroupTitle>
      {list}
    </section>
  )
}
