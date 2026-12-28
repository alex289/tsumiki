import {
  Bell,
  CalendarDays,
  CircleDot,
  CircleUserRound,
  Folder,
  Gauge,
  LockKeyhole,
  Moon,
  Repeat2,
  SignalHigh,
  Tag,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { dueLabel, local, todoGroup } from '../lib/dates'
import { ruleLabel } from '../lib/reminders'
import { isSnoozed, snoozeLabel } from '../lib/snooze'
import { cn } from '../lib/utils'
import type { ProjectView } from '../server/domain/projects'
import { Avatar, LabelChip, Labels, Priority, StatusIcon } from './issue-badges'
import type { Issue } from './issue-form'
import { isClosed, useItemActions, type Field, type Item } from './item-actions'
import { useProject } from './projects'
import { Checkbox } from './ui/checkbox'
import { useNow } from './use-now'

type Todo = NonNullable<ProjectView['work']>['items'][number]

const value =
  'flex min-h-7 w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-2 py-0.5 text-left max-md:min-h-10'

function Row({
  icon: Icon,
  name,
  className,
  children,
}: {
  icon: LucideIcon
  name: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-[104px_minmax(0,1fr)] items-start @min-[28rem]:grid-cols-[92px_minmax(0,1fr)]',
        className,
      )}
    >
      <dt className="flex h-7 items-center gap-2 text-subtle max-md:h-10">
        <Icon size={15} aria-hidden className="shrink-0" />
        {name}
      </dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}

// One field that opens its menu or popover. Fields owned by a source are shown with a lock.
function Property({
  item,
  field,
  icon,
  name,
  label,
  empty,
  disabledReason,
  className,
  children,
}: {
  item: Item
  field: Field
  icon: LucideIcon
  name: string
  // What a screen reader announces as the current value.
  label: string
  empty?: boolean
  disabledReason?: string
  className?: string
  children: ReactNode
}) {
  const { locked, openMenu } = useItemActions()
  const reason = locked(item, field) ?? disabledReason
  return (
    <Row icon={icon} name={name} className={className}>
      <button
        type="button"
        data-field={field}
        aria-label={name + ': ' + label}
        title={reason}
        disabled={!!reason}
        className={cn(
          value,
          'transition-colors enabled:hover:bg-accent disabled:cursor-default',
          empty && 'text-muted-foreground',
        )}
        onClick={(e) => openMenu(field, item, e.currentTarget)}
      >
        {children}
        {reason && (
          <LockKeyhole size={12} aria-hidden className="ml-auto shrink-0 text-muted-foreground" />
        )}
      </button>
    </Row>
  )
}

// The fields that issues and todos have in common.
function Shared({
  item,
  closed,
  assignee,
}: {
  item: Item
  closed: boolean
  assignee?: string | null
}) {
  const { account } = useProject()
  const now = useNow()
  const zone = account.timeZone
  const today = local(now, zone).toPlainDate().toString()
  const due = dueLabel(item, zone, today)
  const snoozed = isSnoozed(item, now)
  const snoozeText = snoozeLabel(item, zone, now, today)
  const snoozeDisplay = snoozed ? (item.snoozedUntil ? 'Until ' + snoozeText : snoozeText) : ''
  const overdue = !closed && !snoozed && todoGroup(item, now, zone) === 'Overdue'
  const [first, ...more] = item.reminders
  const reminders = first && (more.length ? more.length + 1 + ' reminders' : ruleLabel(first, zone))
  return (
    <>
      <Property
        item={item}
        field="priority"
        icon={SignalHigh}
        name="Priority"
        label={item.priority}
        empty={item.priority === 'None'}
      >
        {item.priority !== 'None' && <Priority value={item.priority} />}
        {item.priority}
      </Property>
      <Property
        item={item}
        field="assignee"
        icon={CircleUserRound}
        name="Assignee"
        label={assignee || 'Unassigned'}
        empty={!assignee}
      >
        <Avatar id={item.assigneeId} />
        <span className="min-w-0 flex-1 truncate">{assignee || 'Unassigned'}</span>
      </Property>
      <Property
        item={item}
        field="due"
        icon={CalendarDays}
        name="Due date"
        label={due || 'None'}
        empty={!due}
      >
        <span className={cn(overdue && 'font-medium text-destructive')}>{due || 'None'}</span>
      </Property>
      <Property
        item={item}
        field="schedule"
        icon={Bell}
        name="Reminders"
        label={reminders || 'None'}
        empty={!reminders}
      >
        {reminders || 'None'}
        {reminders && <span className="text-xs text-muted-foreground">Only you</span>}
      </Property>
      <Property
        item={item}
        field="snooze"
        icon={Moon}
        name="Snooze"
        label={snoozeDisplay || 'Not snoozed'}
        empty={!snoozed}
        disabledReason={
          closed
            ? item.projectId
              ? 'Closed issues cannot be snoozed.'
              : 'Completed todos cannot be snoozed.'
            : undefined
        }
      >
        {snoozeDisplay || 'Not snoozed'}
      </Property>
    </>
  )
}

export function IssueProperties({ issue }: { issue: Issue }) {
  const { account, view } = useProject()
  const status = view!.statuses.find((s) => s.id === issue.statusId)!
  const source = issue.external
  const assignee =
    account.members.find((m) => m.userId === issue.assigneeId)?.name ??
    (issue.assigneeId ? 'Former member' : source?.assignees.join(', '))
  const effort =
    issue.effort && view!.current!.effortMode === 'points'
      ? issue.effort + (issue.effort === '1' ? ' point' : ' points')
      : issue.effort
  const labels = [
    ...(source?.labels ?? []),
    ...view!.labels.filter((l) => issue.labelIds.includes(l.id)),
  ]
  return (
    <dl className="grid grid-cols-1 gap-x-4 text-[13px] @min-[28rem]:grid-cols-2">
      <Property item={issue} field="status" icon={CircleDot} name="Status" label={status.name}>
        <StatusIcon status={status} />
        {status.name}
      </Property>
      <Shared item={issue} closed={isClosed(issue, view!.statuses)} assignee={assignee} />
      <Property
        item={issue}
        field="effort"
        icon={Gauge}
        name="Effort"
        label={effort || 'None'}
        empty={!effort}
      >
        {effort || 'None'}
      </Property>
      <Property
        item={issue}
        field="labels"
        icon={Tag}
        name="Labels"
        label={labels.map((l) => l.name).join(', ') || 'None'}
        empty={!labels.length}
        className="col-span-full"
      >
        {labels.length ? <Labels issue={issue} /> : 'None'}
      </Property>
    </dl>
  )
}

export function TodoProperties({ todo }: { todo: Todo }) {
  const { shell } = useProject()
  const { complete } = useItemActions()
  const repeat = todo.recurrence && todo.recurrence[0].toUpperCase() + todo.recurrence.slice(1)
  return (
    <dl className="grid grid-cols-1 gap-x-4 text-[13px] @min-[28rem]:grid-cols-2">
      <Row icon={CircleDot} name="Status">
        <label className={cn(value, 'cursor-pointer transition-colors hover:bg-accent')}>
          <Checkbox checked={!!todo.completedAt} onCheckedChange={() => void complete(todo)} />
          {todo.completedAt ? 'Done' : 'Mark as done'}
        </label>
      </Row>
      <Shared
        item={todo}
        closed={!!todo.completedAt}
        assignee={todo.assignee ?? (todo.assigneeId ? 'Former member' : null)}
      />
      <Property
        item={todo}
        field="repeat"
        icon={Repeat2}
        name="Repeat"
        label={repeat || 'Does not repeat'}
        empty={!repeat}
      >
        {repeat || 'Does not repeat'}
      </Property>
      <Property
        item={todo}
        field="effort"
        icon={Gauge}
        name="Effort"
        label={todo.effort || 'None'}
        empty={!todo.effort}
      >
        {todo.effort || 'None'}
      </Property>
      <Property
        item={todo}
        field="labels"
        icon={Tag}
        name="Labels"
        label={todo.labels.map((l) => l.name).join(', ') || 'None'}
        empty={!todo.labels.length}
      >
        {todo.labels.length ? todo.labels.map((l) => <LabelChip key={l.id} label={l} />) : 'None'}
      </Property>
      {!!shell?.projects.length && (
        <Property
          item={todo}
          field="project"
          icon={Folder}
          name="Project"
          label="Move to project"
          empty
        >
          Move to project…
        </Property>
      )}
    </dl>
  )
}
