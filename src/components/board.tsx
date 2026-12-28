import { useNavigate, useSearch } from '@tanstack/react-router'
import { CalendarDays, Moon, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  KeyboardSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensors,
  useSensor,
  type DragEndEvent,
  type CollisionDetection,
} from '@dnd-kit/core'
import { useProject } from './projects'
import { IssueForm, type Issue } from './issue-form'
import { Button } from './ui/button'
import { Avatar, Labels, Priority, StatusIcon, type Status } from './issue-badges'
import { isClosed } from './item-actions'
import { useNow } from './use-now'
import { dueLabel, local, todoGroup } from '../lib/dates'
import { isSnoozed, snoozeLabel } from '../lib/snooze'
import { cn } from '../lib/utils'

export function Card({ issue }: { issue: Issue }) {
  const { account, view } = useProject()
  const now = useNow()
  const zone = account.timeZone
  const today = local(now, zone).toPlainDate().toString()
  const due = dueLabel(issue, zone, today)
  const snoozed = isSnoozed(issue, now)
  const snooze = snoozeLabel(issue, zone, now, today)
  const overdue =
    !isClosed(issue, view?.statuses ?? []) && !snoozed && todoGroup(issue, now, zone) === 'Overdue'
  return (
    <span className="block">
      <span className="flex min-h-[22px] items-center gap-2 text-xs text-subtle">
        <span className="mr-auto font-mono text-muted-foreground">{issue.key}</span>
        {issue.effort && <span title="Effort">{issue.effort}</span>}
        {issue.priority !== 'None' && <Priority value={issue.priority} />}
        <Avatar id={issue.assigneeId} />
      </span>
      <span className="block mt-1 not-last:mb-2 font-medium text-base leading-snug md:text-sm md:leading-5 wrap-anywhere">
        {issue.title}
      </span>
      <span className="flex flex-wrap gap-1.5 items-center not-has-[>:not(:empty)]:hidden">
        <Labels issue={issue} />
        {snooze && (
          <span className="inline-flex items-center gap-1 text-xs text-subtle">
            <Moon size={13} aria-hidden />
            {snooze}
          </span>
        )}
        {due && (
          <span
            className={cn(
              'inline-flex items-center gap-1 text-xs text-subtle',
              overdue && 'font-medium text-destructive',
            )}
          >
            <CalendarDays size={13} aria-hidden />
            {due}
          </span>
        )}
      </span>
    </span>
  )
}
const cardClass =
  'block w-full text-left rounded-lg border px-3 py-2 bg-card shadow-xs transition-[border-color,box-shadow]'
function DraggableCard({ issue, open }: { issue: Issue; open: () => void }) {
  const { peek } = useSearch({ from: '__root__' })
  const drag = useDraggable({ id: issue.id, disabled: !!issue.external })
  const drop = useDroppable({ id: issue.id, data: { card: true } })
  const { node } = drop
  // The panel takes space from the board and could cover the card that opened it.
  useEffect(() => {
    if (peek === issue.id) node.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [peek, issue.id, node])
  return (
    <div
      ref={drop.setNodeRef}
      className={cn(
        'scroll-mx-6 scroll-my-2 rounded-lg',
        drop.isOver && !drag.isDragging && 'ring-2 ring-brand',
      )}
    >
      <button
        ref={drag.setNodeRef}
        type="button"
        className={cn(
          cardClass,
          !issue.external && 'touch-manipulation cursor-grab! select-none',
          'hover:border-brand/50 hover:shadow-md focus-visible:border-brand',
          peek === issue.id && 'border-brand',
          drag.isDragging && 'opacity-35',
        )}
        data-item={issue.id}
        aria-label={issue.key + ' ' + issue.title}
        onClick={open}
        {...(!issue.external && drag.attributes)}
        {...drag.listeners}
      >
        <Card issue={issue} />
      </button>
    </div>
  )
}

function Column({
  status,
  items,
  open,
  create,
}: {
  status: Status
  items: Issue[]
  open: (i: Issue) => void
  create: () => void
}) {
  const [collapsed, setCollapsed] = useState(
    status.category === 'Done' || status.category === 'Cancelled',
  )
  const drop = useDroppable({ id: status.id })
  return (
    <section
      ref={drop.setNodeRef}
      aria-label={status.name}
      className={cn(
        'flex min-h-0 flex-col rounded-xl',
        collapsed ? 'w-11 shrink-0' : 'flex-1 min-w-56 max-w-lg bg-well',
        drop.isOver && 'bg-brand/5 ring-2 ring-brand/40',
      )}
    >
      <div className={cn('flex shrink-0 items-center', collapsed ? 'h-full' : 'p-1.5')}>
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          className={cn(
            'flex items-center gap-2 font-semibold text-[13px]',
            collapsed
              ? 'flex-col w-full h-full rounded-xl bg-well py-3 transition-colors hover:bg-accent'
              : 'min-w-0 flex-1 px-2 py-1 text-left rounded-md transition-colors hover:bg-foreground/5',
          )}
        >
          <StatusIcon status={status} />
          <span className={collapsed ? '[writing-mode:vertical-rl]' : ''}>{status.name}</span>
          <span className="font-normal text-muted-foreground">{items.length}</span>
        </button>
        {!collapsed && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={'New issue in ' + status.name}
            title={'New issue in ' + status.name}
            className="text-subtle hover:bg-foreground/5"
            onClick={create}
          >
            <Plus />
          </Button>
        )}
      </div>
      {!collapsed && (
        <div className="grid min-h-0 flex-1 auto-rows-max content-start gap-2 overflow-y-auto px-2 pt-0.5 pb-2 [scrollbar-width:thin]">
          {items.map((i) => (
            <DraggableCard key={i.id} issue={i} open={() => open(i)} />
          ))}
          <button
            type="button"
            onClick={create}
            className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-subtle transition-colors hover:bg-foreground/5 hover:text-foreground"
          >
            <Plus size={14} aria-hidden />
            New issue
          </button>
        </div>
      )}
    </section>
  )
}

const collisions: CollisionDetection = (args) => {
  if (!args.pointerCoordinates) return closestCenter(args)
  const { y } = args.pointerCoordinates
  // Cards that are scrolled out of their column still have a place behind its title.
  const hits = pointerWithin(args).filter((hit) => {
    const { data, node } = hit.data!.droppableContainer
    if (!data.current?.card) return true
    const box = node.current?.parentElement?.getBoundingClientRect()
    return !!box && y >= box.top && y <= box.bottom
  })
  const card = hits.find((hit) => hit.data!.droppableContainer.data.current?.card)
  return card ? [card] : hits
}

export function BoardColumns({ issues }: { issues: Issue[] }) {
  const { view, send } = useProject()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A swipe scrolls the column, so a finger has to rest on a card to pick it up.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  )
  const [active, setActive] = useState<Issue>()
  const { peek, todo } = useSearch({ from: '__root__' })
  const navigate = useNavigate()
  const [creating, setCreating] = useState<string>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function move({ active, over }: DragEndEvent) {
    setActive(undefined)
    if (!over || active.id === over.id || saving) return
    const target = issues.find((i) => i.id === over.id)
    const statusId = target?.statusId ?? String(over.id)
    const source = issues.find((i) => i.id === active.id)
    if (!source?.projectId || source.external) return
    const column = issues.filter((i) => i.statusId === statusId && i.id !== source.id)
    const translated = active.rect.current.translated
    const below =
      translated && translated.top + translated.height / 2 > over.rect.top + over.rect.height / 2
    const beforeId = target
      ? below
        ? (column[column.indexOf(target) + 1]?.id ?? null)
        : target.id
      : null
    if (
      source.statusId === statusId &&
      beforeId === (column.find((i) => i.rank > source.rank)?.id ?? null)
    )
      return
    setSaving(true)
    setError('')
    try {
      await send({
        action: 'update',
        issueId: source.id,
        projectId: source.projectId,
        fields: { statusId },
        beforeId,
      })
    } catch {
      setError('Could not move this issue. Check the board and try again.')
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      {error && (
        <p role="alert" className="p-3 text-destructive">
          {error}
        </p>
      )}
      {!issues.length && (
        <output className="block px-6 pt-5 text-subtle">
          {view?.issues.length
            ? 'No issues match these filters. Clear the filters to see all issues.'
            : 'No issues yet. Press C or select New to add the first card.'}
        </output>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={collisions}
        onDragStart={(e) => setActive(issues.find((i) => i.id === e.active.id))}
        onDragEnd={move}
        onDragCancel={() => setActive(undefined)}
      >
        <div
          aria-busy={saving}
          className="relative flex min-h-0 flex-1 items-stretch gap-2.5 overflow-x-auto p-3 md:p-4"
        >
          {view?.statuses.map((status) => (
            <Column
              key={status.id}
              status={status}
              create={() => setCreating(status.id)}
              items={issues.filter((i) => i.statusId === status.id)}
              open={(i) =>
                navigate({
                  to: '.',
                  search: (old) => ({ ...old, todo: undefined, peek: i.id }),
                  replace: !!(peek ?? todo),
                  resetScroll: false,
                })
              }
            />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {active ? (
            <div className={cn(cardClass, 'border-brand shadow-lg ring-2 ring-brand/20')}>
              <Card issue={active} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      {creating && <IssueForm initialStatus={creating} close={() => setCreating(undefined)} />}
    </>
  )
}
