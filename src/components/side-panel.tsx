import { Link, useRouterState, useSearch } from '@tanstack/react-router'
import { ChevronDown, ChevronUp, Maximize2, MessageSquare, SquareCheck, X } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { IssueSummary, PanelTitle } from './issue-detail'
import { focusComment, useItemActions, useItems } from './item-actions'
import { ProjectScope, ProjectTile, useProject } from './projects'
import { TodoProperties } from './properties'
import { Button, buttonVariants } from './ui/button'
import { DetailSkeleton } from './ui/skeleton'

export function SidePanel() {
  const { peek, todo } = useSearch({ from: '__root__' })
  const id = peek ?? todo
  if (!id) return null
  return (
    <aside
      aria-label="Details"
      className="flex flex-col border-l bg-background max-md:fixed max-md:inset-0 max-md:z-30 max-md:border-l-0 md:max-[1099px]:fixed md:max-[1099px]:inset-y-0 md:max-[1099px]:right-0 md:max-[1099px]:z-20 md:max-[1099px]:w-[420px] md:max-[1099px]:shadow-xl min-[1100px]:sticky min-[1100px]:top-0 min-[1100px]:h-dvh min-[1100px]:w-[clamp(380px,26vw,600px)] min-[1100px]:shrink-0"
    >
      <ProjectScope
        key={id}
        issueId={peek}
        work={!peek}
        fallback={
          <Shell>
            <DetailSkeleton label="Loading…" />
          </Shell>
        }
      >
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
  const { step, closeDetails } = useItemActions()
  // Docs and the inbox have no list of items to step through.
  const list = useRouterState({
    select: (s) => ['/', '/board', '/issues'].includes(s.location.pathname),
  })
  return (
    <>
      <header className="flex h-[52px] shrink-0 items-center gap-1 border-b pr-3 pl-5">
        <span className="mr-auto flex min-w-0 items-center gap-2 text-[13px] text-subtle">
          {label}
        </span>
        {actions}
        {list &&
          (
            [
              ['Previous', 'K', -1, ChevronUp],
              ['Next', 'J', 1, ChevronDown],
            ] as const
          ).map(([name, key, direction, Icon]) => (
            <Button
              key={name}
              variant="ghost"
              size="icon"
              aria-label={name}
              title={name + ' (' + key + ')'}
              className="max-md:size-11"
              onClick={() => step(direction)}
            >
              <Icon />
            </Button>
          ))}
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close details"
          title="Close (Esc)"
          className="max-md:size-11"
          onClick={closeDetails}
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
            <Button
              variant="ghost"
              size="icon"
              aria-label="Write a comment"
              title="Write a comment (R)"
              className="max-md:size-11"
              onClick={focusComment}
            >
              <MessageSquare />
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
  const { account, view, send } = useProject()
  const todo = view?.work?.items.find(
    (i) => i.id === id && !i.projectId && i.workspaceId === account.active.id,
  )
  const own = useMemo(() => (todo ? [todo] : []), [todo])
  useItems(own, view?.work?.statuses, view?.labels)
  if (!todo)
    return (
      <Shell>
        <p className="p-5 text-subtle">This todo is no longer available.</p>
      </Shell>
    )
  return (
    <Shell
      label={
        <>
          <SquareCheck size={16} aria-hidden /> Todo
        </>
      }
    >
      <div className="@container grid gap-4 px-5 py-4 *:min-w-0">
        <PanelTitle
          key={todo.title}
          title={todo.title}
          save={(title) => send({ action: 'editTodo', issueId: todo.id, fields: { title } })}
        />
        <TodoProperties todo={todo} />
      </div>
    </Shell>
  )
}
