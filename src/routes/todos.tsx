import { useHydrated } from '@tanstack/react-router'
import { useNow } from '../components/use-now'
import { Repeat2, Bell, ArrowRight } from 'lucide-react'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Page } from '../components/page'
import { useProject } from '../components/projects'
import { Avatar, AvatarFallback } from '../components/ui/avatar'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Checkbox } from '../components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '../components/ui/toggle-group'
import { Priority } from '../components/issue-badges'
import { QuickTodo } from '../components/quick-todo'
import { TodoForm, type Todo } from '../components/todo-form'
import { dueLabel, groups, local, todoGroup } from '../lib/dates'
import { updateAccount } from '../lib/account'

export const Route = createFileRoute('/todos')({ component: Todos })
function Todos() {
  const hydrated = useHydrated()
  const { account, view, send } = useProject()
  const [all, setAll] = useState(false)
  const [mine, setMine] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Todo>()
  const { todo: todoId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const selected =
    editing ?? view?.todos.find((t) => t.id === todoId && t.workspaceId === account.active.id)
  const now = useNow()
  const zone = account.timeZone
  const today = local(now, zone).toPlainDate().toString()
  const todos = (view?.todos ?? []).filter(
    (t) => (all || t.workspaceId === account.active.id) && (!mine || t.assigneeId === account.id),
  )
  const grouped: Partial<Record<(typeof groups)[number], Todo[]>> = {}
  for (const t of todos) {
    const g = todoGroup(t, now, zone)
    ;(grouped[g] ??= []).push(t)
  }
  async function open(todo: Todo) {
    if (todo.workspaceId === account.active.id) return setEditing(todo)
    try {
      const result = await updateAccount({
        data: { action: 'switch', workspaceId: todo.workspaceId },
      })
      if (result.error) throw new Error(result.error)
      location.assign('/todos?todo=' + encodeURIComponent(todo.id))
    } catch {
      setError('Could not open this workspace.')
    }
  }
  return (
    <Page
      title="Todos"
      tabs={
        <ToggleGroup
          aria-label="Todo scope"
          disabled={!hydrated}
          spacing={0}
          value={[all ? 'All workspaces' : 'This workspace']}
          onValueChange={(values) => {
            if (values[0]) setAll(values[0] === 'All workspaces')
          }}
          className="rounded-lg bg-accent p-0.5 max-sm:order-last sm:ml-4"
        >
          {['This workspace', 'All workspaces'].map((name) => (
            <ToggleGroupItem
              key={name}
              value={name}
              size="sm"
              className="h-7 rounded-md px-3 text-[13px] text-subtle aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
            >
              {name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
      actions={
        <Button
          variant={mine ? 'secondary' : 'outline'}
          size="sm"
          aria-pressed={mine}
          disabled={!hydrated}
          onClick={() => setMine(!mine)}
        >
          Only mine
        </Button>
      }
    >
      <div className="max-w-[980px] p-4 md:px-8 md:py-6">
        <QuickTodo />
        {error && (
          <p role="alert" className="mt-3 text-destructive">
            {error}
          </p>
        )}
        {view && !todos.length && (
          <p className="p-4 text-subtle">{mine ? 'No todos assigned to you' : 'No todos yet'}</p>
        )}
        {groups.map((name) => {
          const rows = grouped[name]
          if (!rows) return null
          const overdue = name === 'Overdue'
          const content = rows
            .sort(
              (a, b) =>
                (a.dueAt?.getTime() ?? Date.parse(a.dueDate ?? '')) -
                (b.dueAt?.getTime() ?? Date.parse(b.dueDate ?? '')),
            )
            .map((todo) => {
              const active = todo.workspaceId === account.active.id
              return (
                <div
                  key={todo.id}
                  className="group flex min-h-11 items-center gap-2 rounded-lg px-2 py-1.5 focus-within:bg-muted hover:bg-muted sm:gap-3"
                >
                  <Checkbox
                    aria-label={'Complete ' + todo.title}
                    checked={!!todo.completedAt}
                    disabled={!active}
                    onCheckedChange={async (checked) => {
                      setError('')
                      try {
                        await send({
                          action: 'editTodo',
                          issueId: todo.id,
                          fields: { done: checked },
                        })
                      } catch {
                        setError('Could not change todo.')
                      }
                    }}
                  />
                  <button
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
                    onClick={() => open(todo)}
                  >
                    {todo.priority !== 'None' && <Priority value={todo.priority} />}
                    <span
                      className={
                        'wrap-anywhere ' + (todo.completedAt ? 'text-subtle line-through' : '')
                      }
                    >
                      {todo.title}
                    </span>
                    {todo.labels.map((l) => (
                      <Badge key={l.id} variant="outline" className="gap-1 text-[11px] font-normal">
                        <span className="size-1.5 rounded-full" style={{ background: l.color }} />
                        {l.name}
                      </Badge>
                    ))}
                  </button>
                  <div className="flex max-w-[42%] flex-wrap items-center justify-end gap-x-3 text-xs text-subtle">
                    {all && (
                      <span className="truncate">
                        {account.workspaces.find((w) => w.id === todo.workspaceId)?.name}
                      </span>
                    )}
                    {todo.recurrence && (
                      <span className="flex items-center gap-1">
                        <Repeat2 size={13} />
                        {todo.recurrence}
                      </span>
                    )}
                    {!!todo.reminders.length && <Bell aria-label="Reminder set" size={13} />}
                    <span className={overdue ? 'text-destructive' : ''}>
                      {dueLabel(todo, zone, today)}
                    </span>
                    {todo.assignee && (
                      <Avatar size="sm" title={todo.assignee} className="size-5">
                        <AvatarFallback className="bg-border text-[10px] font-medium text-foreground">
                          {todo.assignee
                            .split(' ')
                            .map((n) => n[0])
                            .join('')
                            .slice(0, 2)
                            .toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                    )}
                  </div>
                  {active && !!view?.projects.length && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            size="xs"
                            variant="outline"
                            aria-label={'Move ' + todo.title + ' to project'}
                            className="group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 md:opacity-0"
                          />
                        }
                      >
                        <ArrowRight />
                        <span className="max-sm:hidden">To project</span>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-64">
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>Move to project</DropdownMenuLabel>
                          {view.projects.map((p) => (
                            <DropdownMenuItem
                              key={p.id}
                              className="gap-2 p-2"
                              onClick={async () => {
                                setError('')
                                try {
                                  await send({
                                    action: 'moveTodo',
                                    issueId: todo.id,
                                    projectId: p.id,
                                  })
                                } catch (err) {
                                  setError(
                                    err instanceof Error ? err.message : 'Could not move todo.',
                                  )
                                }
                              }}
                            >
                              <span className="truncate">{p.name}</span>
                              <span className="ml-auto font-mono text-xs text-subtle">
                                {p.key}-{p.nextNumber}
                              </span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <p className="p-2 text-xs text-subtle">
                          The todo gets an issue key and the first Todo status.
                        </p>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              )
            })
          return name === 'Completed' ? (
            <details key={name} className="mt-5 text-subtle">
              <summary className="cursor-pointer p-2 text-[13px]">
                Completed · {rows.length}
              </summary>
              {content}
            </details>
          ) : (
            <section key={name} className="mt-4">
              <h2
                className={
                  'p-2 text-[13px] font-medium ' +
                  (overdue ? 'text-destructive' : 'text-secondary-foreground')
                }
              >
                {name} <span className="ml-1 text-muted-foreground">{rows.length}</span>
              </h2>
              {content}
            </section>
          )
        })}
      </div>
      {selected && (
        <TodoForm
          key={selected.id}
          todo={selected}
          close={() => {
            setEditing(undefined)
            if (todoId) void navigate({ search: {}, replace: true })
          }}
        />
      )}
    </Page>
  )
}
