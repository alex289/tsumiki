import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { CalendarClock, CalendarDays, Check, CircleUserRound } from 'lucide-react'
import { providerNames, type Provider } from '../lib/connectors'
import { dueFields, dueLabel, instant, local, type Due } from '../lib/dates'
import { priorities } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'
import { Avatar, Priority, StatusIcon, type Status } from './issue-badges'
import { IssueForm } from './issue-form'
import { ProjectScope, ProjectTile, useProject } from './projects'
import { TodoForm } from './todo-form'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from './ui/dropdown-menu'
import { toasts } from './ui/toast'
import { useNow } from './use-now'

export type Item = Due & {
  id: string
  workspaceId: string
  projectId: string | null
  key: string | null
  title: string
  statusId: string | null
  priority: (typeof priorities)[number]
  assigneeId: string | null
  completedAt: Date | null
  recurrence?: string | null
  external?: { provider: Provider; assignees: string[]; sourceDueAt: Date | null } | null
}
export type Field = 'status' | 'priority' | 'assignee' | 'due' | 'project'
export const fieldKeys: Record<Field, string> = {
  status: 'S',
  assignee: 'A',
  due: 'D',
  priority: 'P',
  project: 'M',
}
const fieldNames: Record<Field, string> = {
  status: 'Status',
  assignee: 'Assignee',
  due: 'Due date',
  priority: 'Priority',
  project: 'Move to project',
}
type Changes = Partial<Pick<Item, 'statusId' | 'priority' | 'assigneeId' | 'dueAt' | 'dueDate'>>
type Menu = { item: Item; field: Field; statuses: Status[]; anchor: Element | null }

export function isClosed(item: Item, statuses: Status[]) {
  if (!item.projectId) return !!item.completedAt
  const category = statuses.find((s) => s.id === item.statusId)?.category
  return category === 'Done' || category === 'Cancelled'
}
export function rowOf(id: string) {
  return document.querySelector<HTMLElement>('[data-item="' + CSS.escape(id) + '"]')
}
// Shortcuts stay out of the way while someone types or a dialog or menu is open.
export function shortcutsBlocked(event: KeyboardEvent) {
  const target = event.target
  return (
    event.defaultPrevented ||
    event.isComposing ||
    event.repeat ||
    !!document.querySelector('[role="dialog"],[role="menu"],[role="alertdialog"]') ||
    (target instanceof HTMLElement &&
      (target.isContentEditable ||
        !!target.closest(
          'input:not([type="checkbox"]),textarea,select,[role="textbox"],[role="combobox"],[role="listbox"]',
        )))
  )
}

type Registry = { items: Item[]; statuses: Status[] }
type Actions = {
  register: (entry: Registry) => () => void
  current: () => Item | undefined
  statusesOf: (item: Item) => Status[]
  locked: (item: Item, field?: Field) => string | undefined
  openMenu: (field: Field, item: Item, anchor?: Element | null) => void
  complete: (item: Item) => Promise<void>
  edit: (item: Item) => void
}
const ActionsContext = createContext<Actions | null>(null)
export function useItemActions() {
  const value = useContext(ActionsContext)
  if (!value) throw new Error('Missing item actions')
  return value
}
// Makes the items on screen available to shortcuts, menus and the command palette.
export function useItems(items: Item[] | undefined, statuses: Status[] | undefined) {
  const { register } = useItemActions()
  useEffect(() => {
    if (items && statuses) return register({ items, statuses })
  }, [items, statuses, register])
}

export function ItemActions({ children }: { children: ReactNode }) {
  const { account, shell, send } = useProject()
  const { peek, todo, issue } = useSearch({ from: '__root__' })
  const navigate = useNavigate()
  const registry = useRef(new Set<Registry>())
  const undo = useRef<(() => void) | null>(null)
  const [menu, setMenu] = useState<Menu>()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Item>()

  const register = useCallback((entry: Registry) => {
    registry.current.add(entry)
    return () => {
      registry.current.delete(entry)
    }
  }, [])
  const find = useCallback((id?: string | null) => {
    for (const { items } of registry.current) {
      const item = items.find((i) => i.id === id)
      if (item) return item
    }
  }, [])
  const statusesOf = useCallback((item: Item) => {
    for (const { statuses } of registry.current) {
      const own = statuses.filter((s) => s.projectId === item.projectId)
      if (own.length) return own
    }
    return []
  }, [])
  const current = useCallback(() => {
    const row = document.activeElement?.closest('[data-item]')?.getAttribute('data-item')
    return find(row ?? peek ?? todo ?? issue)
  }, [find, peek, todo, issue])

  const activeId = account.active.id
  const locked = useCallback(
    (item: Item, field?: Field) => {
      if (item.workspaceId !== activeId) return 'Open this item to switch to its workspace first.'
      const source = item.external
      if (
        source &&
        (field === 'status' ||
          (field === 'assignee' && source.assignees.length) ||
          (field === 'due' && source.sourceDueAt))
      )
        return fieldNames[field] + ' is managed by ' + providerNames[source.provider] + '.'
      if (field === 'project' && item.projectId) return 'Only todos can move to a project.'
      if (field === 'status' && !item.projectId) return 'Todos are either open or done.'
    },
    [activeId],
  )
  const notice = useCallback((title: string, action?: () => void, label = 'Undo') => {
    const run =
      action &&
      (() => {
        undo.current = null
        toasts.close(id)
        action()
      })
    undo.current = label === 'Undo' && run ? run : null
    const id = toasts.add({
      title,
      actionProps: run ? { children: label, onClick: run } : undefined,
      onClose() {
        if (undo.current === run) undo.current = null
      },
    })
  }, [])
  const attempt = useCallback(
    async (run: () => Promise<unknown>) => {
      try {
        await run()
        return true
      } catch (error) {
        notice(error instanceof Error ? error.message : 'Could not save your change.')
        return false
      }
    },
    [notice],
  )
  const change = useCallback(
    async (item: Item, fields: Changes, message: string) => {
      const save = (values: Changes) => {
        const { statusId, ...shared } = values
        return item.projectId
          ? send({
              action: 'update',
              projectId: item.projectId,
              issueId: item.id,
              fields: { ...shared, ...(statusId ? { statusId } : {}) },
            })
          : send({ action: 'editTodo', issueId: item.id, fields: shared })
      }
      const before = Object.fromEntries(
        Object.keys(fields).map((key) => [key, item[key as keyof Changes]]),
      )
      if (await attempt(() => save(fields))) notice(message, () => void attempt(() => save(before)))
    },
    [attempt, notice, send],
  )
  const complete = useCallback(
    async (item: Item) => {
      const reason = locked(item, item.projectId ? 'status' : undefined)
      if (reason) return notice(reason)
      const statuses = statusesOf(item)
      const closed = isClosed(item, statuses)
      const message = (closed ? 'Reopened “' : 'Completed “') + item.title + '”'
      if (!item.projectId) {
        const save = (done: boolean) =>
          send({ action: 'editTodo', issueId: item.id, fields: { done } })
        // Completing a repeating todo creates the next one, which an undo would leave behind.
        const undoable = closed || !item.recurrence
        if (await attempt(() => save(!closed)))
          notice(message, undoable ? () => void attempt(() => save(closed)) : undefined)
        return
      }
      const target = statuses.find((s) => s.category === (closed ? 'Todo' : 'Done'))
      if (target) await change(item, { statusId: target.id }, message)
    },
    [attempt, change, locked, notice, send, statusesOf],
  )
  const openMenu = useCallback(
    (field: Field, item: Item, anchor?: Element | null) => {
      const reason = locked(item, field)
      if (reason) return notice(reason)
      setMenu({ field, item, statuses: statusesOf(item), anchor: anchor ?? rowOf(item.id) })
      setOpen(true)
    },
    [locked, notice, statusesOf],
  )
  const edit = useCallback((item: Item) => setEditing(item), [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || shortcutsBlocked(event)) return
      const key = event.key.toLowerCase()
      if (key === 'z' && undo.current) {
        event.preventDefault()
        undo.current()
        return
      }
      const focused = document.activeElement?.closest<HTMLElement>('[data-item]')
      const rows = [...document.querySelectorAll<HTMLElement>('main [data-item]')].filter(
        (row) => row.offsetParent,
      )
      if (key === 'j' || key === 'k') {
        const selected = focused ?? (peek || todo ? rowOf((peek ?? todo)!) : null)
        const index = selected ? rows.indexOf(selected) : -1
        const next = index < 0 ? rows[0] : rows[index + (key === 'j' ? 1 : -1)]
        if (!next) return
        event.preventDefault()
        next.focus()
        next.scrollIntoView({ block: 'nearest' })
        // An open side panel follows the selection, but the page itself stays.
        if ((peek || todo) && next.dataset.away === undefined) next.click()
        return
      }
      if (key === 'escape' && (peek || todo)) {
        event.preventDefault()
        void navigate({
          to: '.',
          search: (old) => ({ ...old, peek: undefined, todo: undefined }),
          replace: true,
        })
        const row = rowOf((peek ?? todo)!)
        row?.focus()
        return
      }
      if (event.shiftKey) return
      const item = current()
      if (!item) return
      if (key === 'x') {
        event.preventDefault()
        const index = focused ? rows.indexOf(focused) : -1
        const neighbor = rows[index + 1] ?? rows[index - 1]
        void complete(item).then(() =>
          // A completed row can leave the list and take the focus with it.
          window.setTimeout(() => {
            if (index >= 0 && document.activeElement === document.body) neighbor?.focus()
          }, 50),
        )
        return
      }
      const field = (Object.keys(fieldKeys) as Field[]).find(
        (name) => fieldKeys[name].toLowerCase() === key,
      )
      if (!field) return
      event.preventDefault()
      openMenu(field, item)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [complete, current, navigate, openMenu, peek, todo])

  const value = useMemo(
    () => ({ register, current, statusesOf, locked, openMenu, complete, edit }),
    [register, current, statusesOf, locked, openMenu, complete, edit],
  )
  return (
    <ActionsContext value={value}>
      {children}
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuContent
          anchor={menu?.anchor}
          className="w-60"
          finalFocus={() =>
            (menu && rowOf(menu.item.id)) ??
            (menu?.anchor instanceof HTMLElement && menu.anchor.isConnected ? menu.anchor : null)
          }
        >
          {menu && (
            <FieldOptions
              {...menu}
              projects={shell?.projects ?? []}
              change={(fields, message) => void change(menu.item, fields, message)}
              edit={() => setEditing(menu.item)}
              move={(project) => {
                const { id } = menu.item
                void attempt(() =>
                  send({ action: 'moveTodo', issueId: id, projectId: project.id }),
                ).then((done) => {
                  if (!done) return
                  // The todo is an issue now, so its panel has a different address.
                  if (todo === id)
                    void navigate({
                      to: '.',
                      search: (old) => ({ ...old, todo: undefined, peek: id }),
                      replace: true,
                    })
                  notice(
                    'Moved to ' + project.name,
                    () => void navigate({ to: '.', search: (old) => ({ ...old, peek: id }) }),
                    'Open',
                  )
                })
              }}
            />
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {editing && <EditItem item={editing} close={() => setEditing(undefined)} />}
    </ActionsContext>
  )
}

function EditItem({ item, close }: { item: Item; close: () => void }) {
  return (
    <ProjectScope issueId={item.projectId ? item.id : undefined} work={!item.projectId}>
      <EditForm item={item} close={close} />
    </ProjectScope>
  )
}
function EditForm({ item, close }: { item: Item; close: () => void }) {
  const { view } = useProject()
  if (item.projectId) {
    const issue = view?.issues.find((i) => i.id === item.id)
    return issue ? <IssueForm issue={issue} close={close} /> : null
  }
  const todo = view?.work?.items.find((i) => i.id === item.id)
  return todo ? <TodoForm todo={todo} close={close} /> : null
}

function FieldOptions({
  item,
  field,
  statuses,
  projects,
  change,
  edit,
  move,
}: Menu & {
  projects: ProjectView['projects']
  change: (fields: Changes, message: string) => void
  edit: () => void
  move: (project: ProjectView['projects'][number]) => void
}) {
  const { account } = useProject()
  const now = useNow()
  const zone = account.timeZone
  const option = (
    key: string,
    icon: ReactNode,
    label: ReactNode,
    selected: boolean,
    onClick: () => void,
  ) => (
    <DropdownMenuItem key={key} className="gap-2.5 p-2" onClick={onClick}>
      <span className="grid w-5 shrink-0 place-items-center">{icon}</span>
      <span className="truncate">{label}</span>
      {selected && <Check className="ml-auto" aria-label="Selected" />}
    </DropdownMenuItem>
  )
  let options: ReactNode
  if (field === 'status')
    options = statuses.map((s) =>
      option(s.id, <StatusIcon status={s} />, s.name, s.id === item.statusId, () =>
        change({ statusId: s.id }, 'Moved to ' + s.name),
      ),
    )
  else if (field === 'priority')
    options = priorities.map((p) =>
      option(p, <Priority value={p} />, p, p === item.priority, () =>
        change({ priority: p }, 'Priority set to ' + p),
      ),
    )
  else if (field === 'assignee')
    options = [
      option('none', <CircleUserRound />, 'Unassigned', !item.assigneeId, () =>
        change({ assigneeId: null }, 'Assignee removed'),
      ),
      ...account.members.map((m) =>
        option(m.userId, <Avatar id={m.userId} />, m.name, m.userId === item.assigneeId, () =>
          change({ assigneeId: m.userId }, 'Assigned to ' + m.name),
        ),
      ),
    ]
  else if (field === 'project')
    options = projects.map((p) =>
      option(p.id, <ProjectTile id={p.id} />, p.name, false, () => move(p)),
    )
  else {
    const today = local(now, zone).toPlainDate()
    const selected = dueFields(item, zone)
    const days = [
      ['Today', today],
      ['Tomorrow', today.add({ days: 1 })],
      ['Next Monday', today.add({ days: 8 - today.dayOfWeek })],
      ['In two weeks', today.add({ days: 14 })],
    ] as const
    options = (
      <>
        {days.map(([label, day]) => {
          const date = day.toString()
          // A deadline with a time keeps it when only the day moves.
          const due = selected.time
            ? { dueAt: instant(date, selected.time, zone), dueDate: null }
            : { dueAt: null, dueDate: date }
          return option(label, <CalendarDays />, label, selected.date === date, () =>
            change(due, 'Due ' + dueLabel(due, zone, today.toString())),
          )
        })}
        {option('none', <CalendarDays />, 'No date', !selected.date, () =>
          change({ dueAt: null, dueDate: null }, 'Due date removed'),
        )}
        <DropdownMenuSeparator />
        {option('custom', <CalendarClock />, 'Date, time and reminders…', false, edit)}
      </>
    )
  }
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel className="truncate">
        {fieldNames[field]} · {item.key ?? item.title}
      </DropdownMenuLabel>
      {options}
    </DropdownMenuGroup>
  )
}
