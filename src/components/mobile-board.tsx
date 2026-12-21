import { Link } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useState, useRef, useEffect } from 'react'
import { useProject } from './projects'
import type { useFilters } from './filters'
import { Card } from './board'
import { IssueForm } from './issue-form'
import { Button } from './ui/button'
import { cn } from '../lib/utils'

export function MobileBoard({ issues, button, panel }: ReturnType<typeof useFilters>) {
  const { view } = useProject()
  const [selected, setSelected] = useState('')
  const [creating, setCreating] = useState(false)
  const start = useRef<{ x: number; y: number } | null>(null)
  const currentChip = useRef<HTMLButtonElement>(null)
  const statuses = view?.statuses ?? []
  const status =
    statuses.find((s) => s.id === selected) ??
    statuses.find((s) => s.category === 'In Progress') ??
    statuses[0]
  useEffect(() => {
    currentChip.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [status?.id])
  if (!view?.current || !status) return null
  const cards = issues.filter((i) => i.statusId === status.id)
  const index = statuses.indexOf(status)
  return (
    <div className="flex flex-col h-[calc(100dvh-132px-env(safe-area-inset-bottom))]">
      <nav
        aria-label="Status"
        className="flex gap-2 overflow-x-auto px-4 pt-1 pb-2.5 [scrollbar-width:none] shrink-0"
      >
        {statuses.map((s) => (
          <button
            type="button"
            key={s.id}
            aria-pressed={status === s}
            ref={status === s ? currentChip : null}
            onClick={() => setSelected(s.id)}
            className={cn(
              'flex items-center shrink-0 gap-1.5 px-3.5 h-10 border rounded-full font-medium aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:border-primary',
              s !== status &&
                (s.category === 'Done' || s.category === 'Cancelled') &&
                'border-dashed',
            )}
          >
            <span aria-hidden className="size-2 rounded-full" style={{ background: s.color }} />
            {s.name}
            <span className="font-normal opacity-75">
              {issues.filter((i) => i.statusId === s.id).length}
            </span>
          </button>
        ))}
      </nav>
      <div aria-hidden className="flex justify-center gap-1.5 pb-2 overflow-hidden shrink-0">
        {statuses.map((s) => (
          <span
            key={s.id}
            className={cn(
              'h-1.5 rounded-full',
              s === status ? 'w-[18px] bg-secondary-foreground' : 'w-1.5 bg-divider',
            )}
          />
        ))}
      </div>
      <section
        key={status.id}
        aria-label={status.name}
        className="overflow-y-auto grow touch-pan-y bg-muted border-t px-4 pb-24 pt-4"
        onTouchStart={(e) => {
          const touch = e.touches[0]
          start.current = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null
        }}
        onTouchCancel={() => {
          start.current = null
        }}
        onTouchEnd={(e) => {
          const point = start.current
          start.current = null
          if (!point) return
          const dx = e.changedTouches[0].clientX - point.x
          const dy = e.changedTouches[0].clientY - point.y
          if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.5) return
          const next = statuses[index + (dx < 0 ? 1 : -1)]
          if (next) setSelected(next.id)
        }}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h1 className="font-semibold text-[15px] wrap-anywhere">{status.name}</h1>
          <span className="text-xs text-subtle shrink-0 ml-auto">Swipe statuses</span>
          {button}
        </div>
        {panel}
        <div className="grid gap-2.5">
          {!cards.length && (
            <p className="py-2 text-subtle text-center">
              {view.issues.some((i) => i.statusId === status.id)
                ? 'No issues match these filters'
                : 'No issues in this status yet'}
            </p>
          )}
          {cards.map((i) => (
            <Link
              className="block rounded-xl p-3.5 border bg-card shadow-xs"
              to="/issues"
              search={{ project: i.projectId!, issue: i.id }}
              key={i.id}
            >
              <Card issue={i} />
            </Link>
          ))}
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex items-center justify-center gap-1 text-subtle rounded-xl border border-dashed border-divider min-h-12 wrap-anywhere"
          >
            <Plus size={14} /> Issue in {status.name}
          </button>
        </div>
      </section>
      <Button
        aria-label="New issue"
        size="icon"
        className="fixed bottom-[calc(84px+env(safe-area-inset-bottom))] right-4 size-14 rounded-[18px] shadow-lg"
        onClick={() => setCreating(true)}
      >
        <Plus className="size-5" />
      </Button>
      {creating && <IssueForm initialStatus={status.id} close={() => setCreating(false)} />}
    </div>
  )
}
