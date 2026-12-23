import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import {
  Bell,
  CalendarDays,
  CircleUserRound,
  FolderInput,
  Maximize2,
  Pencil,
  Repeat2,
  SquareCheck,
  X,
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { dueLabel, local } from '../lib/dates'
import { Avatar, Priority } from './issue-badges'
import { IssueSummary, panelChip, PanelTitle } from './issue-detail'
import { useItemActions, useItems } from './item-actions'
import { ProjectScope, ProjectTile, useProject } from './projects'
import { Badge } from './ui/badge'
import { Button, buttonVariants } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { useNow } from './use-now'

const loading = <output className="block p-5 text-subtle">Loading…</output>

export function SidePanel() {
  const { peek, todo } = useSearch({ from: '__root__' })
  const id = peek ?? todo
  if (!id) return null
  return (
    <aside
      aria-label="Details"
      className="flex flex-col border-l bg-background max-md:fixed max-md:inset-0 max-md:z-30 max-md:border-l-0 md:max-[1099px]:fixed md:max-[1099px]:inset-y-0 md:max-[1099px]:right-0 md:max-[1099px]:z-20 md:max-[1099px]:w-[420px] md:max-[1099px]:shadow-xl min-[1100px]:sticky min-[1100px]:top-0 min-[1100px]:h-dvh min-[1100px]:w-[400px] min-[1100px]:shrink-0"
    >
      <ProjectScope key={id} issueId={peek} work={!peek} fallback={<Shell>{loading}</Shell>}>
        {peek ? <IssuePanel id={peek} /> : <TodoPanel id={id} />}
      </ProjectScope>
    </aside>
  )
}

function Shell({
  label,
  actions,
  children,
}: {
  label?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  const navigate = useNavigate()
  return (
    <>
      <header className="flex h-[63px] shrink-0 items-center gap-1 border-b pr-3 pl-5">
        <span className="mr-auto flex min-w-0 items-center gap-2 text-[13px] text-subtle">
          {label}
        </span>
        {actions}
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close details"
          title="Close (Esc)"
          className="max-md:size-11"
          onClick={() =>
            navigate({
              to: '.',
              search: (old) => ({ ...old, peek: undefined, todo: undefined }),
              replace: true,
              resetScroll: false,
            })
          }
        >
          <X />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]">
        {children}
      </div>
    </>
  )
}

function IssuePanel({ id }: { id: string }) {
  const { view } = useProject()
  const { edit } = useItemActions()
  const item = view?.issues.find((i) => i.id === id)
  return (
    <Shell
      label={
        item && (
          <>
            <ProjectTile id={item.projectId!} />
            <span className="font-mono">{item.key}</span>
          </>
        )
      }
      actions={
        item && (
          <>
            <Button variant="ghost" size="sm" onClick={() => edit(item)}>
              <Pencil />
              Edit
            </Button>
            <Link
              to="/issues"
              search={{ project: item.projectId!, issue: item.id }}
              aria-label="Open full page"
              title="Open full page"
              className={buttonVariants({
                variant: 'ghost',
                size: 'icon',
                className: 'max-md:size-11',
              })}
            >
              <Maximize2 />
            </Link>
          </>
        )
      }
    >
      <IssueSummary issueId={id} />
    </Shell>
  )
}

function TodoPanel({ id }: { id: string }) {
  const { account, view, shell, send } = useProject()
  const { complete, edit, openMenu } = useItemActions()
  const [error, setError] = useState('')
  const now = useNow()
  const todo = view?.work?.items.find(
    (i) => i.id === id && !i.projectId && i.workspaceId === account.active.id,
  )
  const own = useMemo(() => (todo ? [todo] : []), [todo])
  useItems(own, view?.work?.statuses)
  if (!todo)
    return (
      <Shell>
        <p className="p-5 text-subtle">This todo is no longer available.</p>
      </Shell>
    )
  const today = local(now, account.timeZone).toPlainDate().toString()
  const due = dueLabel(todo, account.timeZone, today)
  return (
    <Shell
      label={
        <>
          <SquareCheck size={16} aria-hidden /> Todo
        </>
      }
      actions={
        <Button variant="ghost" size="sm" onClick={() => edit(todo)}>
          <Pencil />
          Edit
        </Button>
      }
    >
      <div className="p-5">
        <PanelTitle
          key={todo.title}
          title={todo.title}
          save={async (title) => {
            setError('')
            try {
              await send({ action: 'editTodo', issueId: todo.id, fields: { title } })
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not save the title.')
            }
          }}
        />
        {error && (
          <p role="alert" className="mt-2 text-destructive">
            {error}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-1.5">
          <label className={panelChip + ' cursor-pointer'}>
            <Checkbox checked={!!todo.completedAt} onCheckedChange={() => void complete(todo)} />
            {todo.completedAt ? 'Done' : 'Mark as done'}
          </label>
          <button
            type="button"
            className={panelChip}
            aria-label={'Due date: ' + (due || 'None')}
            onClick={(e) => openMenu('due', todo, e.currentTarget)}
          >
            <CalendarDays size={15} />
            {due || 'Due date'}
          </button>
          <button
            type="button"
            className={panelChip}
            aria-label={'Priority: ' + todo.priority}
            onClick={(e) => openMenu('priority', todo, e.currentTarget)}
          >
            <Priority value={todo.priority} />
            {todo.priority === 'None' ? 'Priority' : todo.priority}
          </button>
          <button
            type="button"
            className={panelChip}
            aria-label={'Assignee: ' + (todo.assignee ?? 'Unassigned')}
            onClick={(e) => openMenu('assignee', todo, e.currentTarget)}
          >
            {todo.assigneeId ? <Avatar id={todo.assigneeId} /> : <CircleUserRound size={15} />}
            {todo.assignee ?? 'Assign'}
          </button>
          {!!shell?.projects.length && (
            <button
              type="button"
              className={panelChip}
              onClick={(e) => openMenu('project', todo, e.currentTarget)}
            >
              <FolderInput size={15} />
              Move to project
            </button>
          )}
          {todo.labels.map((l) => (
            <Badge key={l.id} variant="outline" className="h-8 gap-1.5 px-2.5 font-normal">
              <span className="size-1.5 rounded-full" style={{ background: l.color }} />
              {l.name}
            </Badge>
          ))}
        </div>
        {(todo.recurrence || !!todo.reminders.length) && (
          <div className="mt-5 grid gap-2 text-[13px] text-subtle">
            {todo.recurrence && (
              <p className="flex items-center gap-2">
                <Repeat2 size={15} aria-hidden /> Repeats {todo.recurrence}
              </p>
            )}
            {!!todo.reminders.length && (
              <p className="flex items-center gap-2">
                <Bell size={15} aria-hidden />
                {todo.reminders.length === 1
                  ? '1 reminder'
                  : todo.reminders.length + ' reminders'}{' '}
                · Only you
              </p>
            )}
          </div>
        )}
      </div>
    </Shell>
  )
}
