import { useHydrated } from '@tanstack/react-router'
import { useNow } from '../components/use-now'
import { Menu } from '@base-ui/react/menu'
import { Repeat2, Bell, ArrowRight } from 'lucide-react'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Page } from '../components/page'
import { useProject } from '../components/projects'
import { Button } from '../components/ui/button'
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
        <fieldset
          aria-label="Todo scope"
          className="flex rounded-lg bg-accent p-0.5 sm:ml-4 max-sm:order-last"
        >
          {['This workspace', 'All workspaces'].map((name, i) => (
            <button
              key={name}
              aria-pressed={all === !!i}
              disabled={!hydrated}
              onClick={() => setAll(!!i)}
              className="rounded-md px-3 py-1 text-[13px] text-subtle aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
            >
              {name}
            </button>
          ))}
        </fieldset>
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
                  className="group flex min-h-11 items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted focus-within:bg-muted sm:gap-3"
                >
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary"
                    aria-label={'Complete ' + todo.title}
                    checked={!!todo.completedAt}
                    disabled={!active}
                    onChange={async (e) => {
                      setError('')
                      try {
                        await send({
                          action: 'editTodo',
                          issueId: todo.id,
                          fields: { done: e.target.checked },
                        })
                      } catch {
                        setError('Could not change todo.')
                      }
                    }}
                  />
                  <button
                    className="flex flex-1 items-center flex-wrap gap-2 text-left min-w-0"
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
                      <span
                        key={l.id}
                        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
                      >
                        <span className="size-1.5 rounded-full" style={{ background: l.color }} />
                        {l.name}
                      </span>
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
                      <span
                        title={todo.assignee}
                        className="grid size-5 place-items-center rounded-full bg-border text-[10px] font-medium"
                      >
                        {todo.assignee
                          .split(' ')
                          .map((n) => n[0])
                          .join('')
                          .slice(0, 2)
                          .toUpperCase()}
                      </span>
                    )}
                  </div>
                  {active && !!view?.projects.length && (
                    <Menu.Root>
                      <Menu.Trigger
                        aria-label={'Move ' + todo.title + ' to project'}
                        className="flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs md:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 aria-expanded:opacity-100"
                      >
                        <ArrowRight size={14} />
                        <span className="max-sm:hidden">To project</span>
                      </Menu.Trigger>
                      <Menu.Portal>
                        <Menu.Positioner align="end" sideOffset={4} className="z-20">
                          <Menu.Popup className="w-64 rounded-xl border bg-popover shadow-lg p-1">
                            <p className="px-2 py-1 text-xs text-subtle">Move to project</p>
                            {view.projects.map((p) => (
                              <Menu.Item
                                key={p.id}
                                className="flex items-center gap-2 rounded-md p-2 text-sm data-highlighted:bg-muted outline-none cursor-pointer"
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
                              </Menu.Item>
                            ))}
                            <p className="mt-1 border-t p-2 text-xs text-subtle">
                              The todo gets an issue key and the first Todo status.
                            </p>
                          </Menu.Popup>
                        </Menu.Positioner>
                      </Menu.Portal>
                    </Menu.Root>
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
