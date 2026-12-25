import { useNavigate, useSearch } from '@tanstack/react-router'
import { CalendarDays } from 'lucide-react'
import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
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
import type { Issue } from './issue-form'
import { Avatar, Labels, Priority, StatusIcon, type Status } from './issue-badges'
import { isClosed } from './item-actions'
import { useNow } from './use-now'
import { dueLabel, local, todoGroup } from '../lib/dates'
import { cn } from '../lib/utils'

export function Card({ issue }: { issue: Issue }) {
  const { account, view } = useProject()
  const now = useNow()
  const zone = account.timeZone
  const due = dueLabel(issue, zone, local(now, zone).toPlainDate().toString())
  const overdue =
    !isClosed(issue, view?.statuses ?? []) && todoGroup(issue, now, zone) === 'Overdue'
  return (
    <span className="block">
      <span className="flex items-center justify-between">
        <span className="text-xs font-mono text-muted-foreground">{issue.key}</span>
        {issue.priority !== 'None' && <Priority value={issue.priority} />}
      </span>
      <span className="block mt-2 not-last:mb-2.5 font-medium text-base leading-snug md:text-sm md:leading-5 wrap-anywhere">
        {issue.title}
      </span>
      <span className="flex flex-wrap gap-1.5 items-center not-has-[>:not(:empty)]:hidden">
        <Labels issue={issue} />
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
        {(issue.effort || issue.assigneeId) && (
          <span className="ml-auto flex items-center gap-1.5 text-xs text-subtle">
            {issue.effort && <span title="Effort">{issue.effort}</span>}
            <Avatar id={issue.assigneeId} />
          </span>
        )}
      </span>
    </span>
  )
}
const cardClass =
  'block w-full text-left rounded-lg border p-3 bg-card shadow-xs transition-[border-color,box-shadow]'
function DraggableCard({ issue, open }: { issue: Issue; open: () => void }) {
  const { peek } = useSearch({ from: '__root__' })
  const drag = useDraggable({ id: issue.id, disabled: !!issue.external })
  const drop = useDroppable({ id: issue.id, data: { card: true } })
  return (
    <div
      ref={drop.setNodeRef}
      className={cn('rounded-lg', drop.isOver && !drag.isDragging && 'ring-2 ring-brand')}
    >
      <button
        ref={drag.setNodeRef}
        type="button"
        className={cn(
          cardClass,
          !issue.external && 'touch-none cursor-grab!',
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
}: {
  status: Status
  items: Issue[]
  open: (i: Issue) => void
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
        'rounded-xl',
        collapsed ? 'w-11 shrink-0' : 'flex-1 min-w-56 bg-well p-2',
        drop.isOver && 'bg-brand/5 ring-2 ring-brand/40',
      )}
    >
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed(!collapsed)}
        className={cn(
          'flex items-center gap-2 font-semibold text-[13px]',
          collapsed
            ? 'flex-col w-full h-full rounded-xl bg-well py-3 transition-colors hover:bg-accent'
            : 'w-full px-1.5 py-1 mb-2 text-left rounded-md transition-colors hover:bg-foreground/5',
        )}
      >
        <StatusIcon status={status} />
        <span className={collapsed ? '[writing-mode:vertical-rl]' : ''}>{status.name}</span>
        <span className="font-normal text-muted-foreground">{items.length}</span>
      </button>
      {!collapsed && (
        <div className="grid gap-2">
          {items.map((i) => (
            <DraggableCard key={i.id} issue={i} open={() => open(i)} />
          ))}
        </div>
      )}
    </section>
  )
}

const collisions: CollisionDetection = (args) => {
  if (!args.pointerCoordinates) return closestCenter(args)
  const hits = pointerWithin(args)
  const card = hits.find((hit) => hit.data?.droppableContainer.data.current?.card)
  return card ? [card] : hits
}

export function BoardColumns({ issues }: { issues: Issue[] }) {
  const { view, send } = useProject()
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  )
  const [active, setActive] = useState<Issue>()
  const navigate = useNavigate()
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
          className="relative flex items-stretch gap-3 min-h-[calc(100dvh-108px)] overflow-x-auto px-4 py-5 md:px-6"
        >
          {view?.statuses.map((status) => (
            <Column
              key={status.id}
              status={status}
              items={issues.filter((i) => i.statusId === status.id)}
              open={(i) =>
                navigate({
                  to: '.',
                  search: (old) => ({ ...old, todo: undefined, peek: i.id }),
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
    </>
  )
}
