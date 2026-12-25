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
import { CalendarClock, CalendarDays, Check, CircleUserRound, Gauge, Repeat2 } from 'lucide-react'
import { providerNames, type Provider } from '../lib/connectors'
import { dueFields, dueLabel, instant, local, type Due } from '../lib/dates'
import { priorities, sizes } from '../lib/project'
import type { Frequency } from '../lib/recurrence'
import type { Rule } from '../lib/reminders'
import type { ProjectView } from '../server/domain/projects'
import { EffortEditor, LabelEditor, ScheduleEditor } from './field-editors'
import { Avatar, Priority, StatusIcon, type Status } from './issue-badges'
import { ProjectTile, useProject } from './projects'
import { repeatItems } from './schedule'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from './ui/dropdown-menu'
import { Popover, PopoverContent } from './ui/popover'
import { cn } from '../lib/utils'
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
  effort: string | null
  reminders: Rule[]
  recurrence?: Frequency | null
  // Issues of a project list the IDs, My work and todos the labels themselves.
  labelIds?: string[]
  labels?: { id: string }[]
  external?: { provider: Provider; assignees: string[]; sourceDueAt: Date | null } | null
}
type MenuField = 'status' | 'priority' | 'assignee' | 'due' | 'project' | 'sizes' | 'repeat'
type EditorField = 'schedule' | 'labels' | 'effort'
export type Field = Exclude<MenuField, 'sizes'> | EditorField
export const fieldKeys = {
  status: 'S',
  assignee: 'A',
  due: 'D',
  priority: 'P',
  project: 'M',
} satisfies Partial<Record<Field, string>>
type ShortcutField = keyof typeof fieldKeys
const fieldNames: Record<MenuField | EditorField, string> = {
  status: 'Status',
  assignee: 'Assignee',
  due: 'Due date',
  priority: 'Priority',
  project: 'Move to project',
  sizes: 'Effort',
  effort: 'Effort',
  repeat: 'Repeat',
  schedule: 'Due date and reminders',
  labels: 'Labels',
}
export type Changes = Partial<
  Pick<Item, 'statusId' | 'priority' | 'assigneeId' | 'dueAt' | 'dueDate' | 'effort'> & {
    labelIds: string[]
    reminders: Rule[]
    recurrence: Frequency | null
  }
>
type Menu = { item: Item; field: MenuField; statuses: Status[]; anchor: Element | null }
type Editor = {
  item: Item
  field: EditorField
  labels: ProjectView['labels']
  anchor: Element | null
  // Tells apart two openings for the same item.
  opened: number
}

const labelsOf = (item: Item) => item.labelIds ?? item.labels?.map((l) => l.id) ?? []
// Focus returns to the control that opened the menu, or to the row when that is part of a list.
function returnFocus({ item, anchor }: { item: Item; anchor: Element | null }) {
  const row = rowOf(item.id)
  const own = anchor instanceof HTMLElement && anchor.isConnected ? anchor : null
  return own && !row?.parentElement?.contains(own) ? own : (row ?? own)
}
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

type Registry = {
  items: Item[]
  statuses: Status[]
  labels?: ProjectView['labels']
  effortMode?: 'points' | 'sizes'
}
type Actions = {
  register: (entry: Registry) => () => void
  current: () => Item | undefined
  statusesOf: (item: Item) => Status[]
  locked: (item: Item, field?: Field) => string | undefined
  openMenu: (field: Field, item: Item, anchor?: Element | null) => void
  complete: (item: Item) => Promise<void>
}
const ActionsContext = createContext<Actions | null>(null)
export function useItemActions() {
  const value = useContext(ActionsContext)
  if (!value) throw new Error('Missing item actions')
  return value
}
// Makes the items on screen available to shortcuts, menus and the command palette.
// Labels and effort can only be edited where the details of the project are known.
export function useItems(
  items: Item[] | undefined,
  statuses: Status[] | undefined,
  labels?: Registry['labels'],
  effortMode?: Registry['effortMode'],
) {
  const { register } = useItemActions()
  useEffect(() => {
    if (items && statuses) return register({ items, statuses, labels, effortMode })
  }, [items, statuses, labels, effortMode, register])
}

export function ItemActions({ children }: { children: ReactNode }) {
  const { account, shell, send } = useProject()
  const { peek, todo, issue } = useSearch({ from: '__root__' })
  const navigate = useNavigate()
  const registry = useRef(new Set<Registry>())
  const undo = useRef<(() => void) | null>(null)
  const [menu, setMenu] = useState<Menu>()
  const [open, setOpen] = useState(false)
  const [editor, setEditor] = useState<Editor>()
  const [editing, setEditing] = useState(false)
  const [labelIds, setLabelIds] = useState<string[]>([])
  const opened = useRef(0)
  // The menu must not take the focus back while an editor opens in its place.
  const handOff = useRef(false)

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
        if (!item.projectId) return send({ action: 'editTodo', issueId: item.id, fields: shared })
        const { recurrence: _, ...own } = shared
        return send({
          action: 'update',
          projectId: item.projectId,
          issueId: item.id,
          fields: { ...own, ...(statusId ? { statusId } : {}) },
        })
      }
      const old: Changes = { ...item, labelIds: labelsOf(item) }
      const before: Changes = Object.fromEntries(
        Object.keys(fields).map((key) => [key, old[key as keyof Changes] ?? null]),
      )
      // Removing a deadline also removes the reminders that depend on it.
      if (('dueAt' in fields || 'dueDate' in fields) && item.reminders.length)
        before.reminders = item.reminders
      const saved = await attempt(() => save(fields))
      if (saved) notice(message, () => void attempt(() => save(before)))
      return saved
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
      // The full page has no row, so shortcuts open the menu at the field itself.
      const target =
        anchor ?? rowOf(item.id) ?? document.querySelector('[data-field="' + field + '"]')
      const menu = (field: MenuField) => {
        setMenu({ field, item, statuses: statusesOf(item), anchor: target })
        setOpen(true)
      }
      const project = [...registry.current].find(
        (entry) => entry.labels && entry.items.some((i) => i.id === item.id),
      )
      if (field === 'effort' && item.projectId && project?.effortMode === 'sizes')
        return menu('sizes')
      // A todo can only repeat from a due date, so both are set together.
      if (field === 'repeat' && !item.dueAt && !item.dueDate) field = 'schedule'
      if (field !== 'schedule' && field !== 'labels' && field !== 'effort') return menu(field)
      setLabelIds(labelsOf(item))
      setEditor({
        field,
        item,
        labels: project?.labels ?? [],
        anchor: target,
        opened: ++opened.current,
      })
      setEditing(true)
    },
    [locked, notice, statusesOf],
  )
  function closeEditor() {
    // A slow save must not close the editor that was opened in the meantime.
    if (editor?.opened !== opened.current) return
    setEditing(false)
    if (!editing || editor?.field !== 'labels') return
    const before = labelsOf(editor.item)
    if (labelIds.length !== before.length || labelIds.some((id) => !before.includes(id)))
      void change(editor.item, { labelIds }, 'Labels updated')
  }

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
      const field = (Object.keys(fieldKeys) as ShortcutField[]).find(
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
    () => ({ register, current, statusesOf, locked, openMenu, complete }),
    [register, current, statusesOf, locked, openMenu, complete],
  )
  return (
    <ActionsContext value={value}>
      {children}
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuContent
          anchor={menu?.anchor}
          className="w-60"
          finalFocus={() => {
            if (!handOff.current) return menu ? returnFocus(menu) : null
            handOff.current = false
            return false
          }}
        >
          {menu && (
            <FieldOptions
              {...menu}
              projects={shell?.projects ?? []}
              change={(fields, message) => void change(menu.item, fields, message)}
              schedule={() => {
                handOff.current = true
                openMenu('schedule', menu.item, menu.anchor)
              }}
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
      <Popover open={editing} onOpenChange={(next) => !next && closeEditor()}>
        <PopoverContent
          anchor={editor?.anchor}
          align="start"
          className={cn(
            'max-h-(--available-height) overflow-y-auto',
            editor?.field === 'schedule'
              ? 'w-[min(26rem,calc(100vw-1rem))] p-4'
              : editor?.field === 'effort'
                ? 'w-56 p-3'
                : 'w-64',
          )}
          finalFocus={() => (editor ? returnFocus(editor) : null)}
        >
          {editor?.field === 'schedule' && (
            <ScheduleEditor
              key={editor.opened}
              item={editor.item}
              locked={!!locked(editor.item, 'due')}
              save={(fields) => change(editor.item, fields, scheduleMessage(fields, account))}
              close={closeEditor}
            />
          )}
          {editor?.field === 'effort' && (
            <EffortEditor
              key={editor.opened}
              item={editor.item}
              save={(fields) => change(editor.item, fields, effortMessage(fields.effort))}
              close={closeEditor}
            />
          )}
          {editor?.field === 'labels' && (
            <LabelEditor
              key={editor.opened}
              item={editor.item}
              labels={editor.labels}
              selected={labelIds}
              onChange={setLabelIds}
            />
          )}
        </PopoverContent>
      </Popover>
    </ActionsContext>
  )
}

const effortMessage = (effort?: string | null) =>
  effort ? 'Effort set to ' + effort : 'Effort removed'
const repeatMessage = (recurrence?: Frequency | null) =>
  recurrence ? 'Repeats ' + recurrence : 'No longer repeats'
function scheduleMessage(fields: Changes, { timeZone }: { timeZone: string }) {
  if ('dueAt' in fields || 'dueDate' in fields) {
    const label = dueLabel(
      { dueAt: fields.dueAt ?? null, dueDate: fields.dueDate ?? null },
      timeZone,
    )
    return label ? 'Due ' + label : 'Due date removed'
  }
  return fields.reminders ? 'Reminders updated' : repeatMessage(fields.recurrence)
}

function FieldOptions({
  item,
  field,
  statuses,
  projects,
  change,
  schedule,
  move,
}: Menu & {
  projects: ProjectView['projects']
  change: (fields: Changes, message: string) => void
  schedule: () => void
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
  else if (field === 'sizes')
    options = [null, ...sizes].map((size) =>
      option(size ?? 'none', <Gauge />, size ?? 'None', size === item.effort, () =>
        change({ effort: size }, effortMessage(size)),
      ),
    )
  else if (field === 'repeat')
    options = repeatItems.map(({ value, label }) => {
      const recurrence = value || null
      return option(value, <Repeat2 />, label, recurrence === (item.recurrence ?? null), () =>
        change({ recurrence }, repeatMessage(recurrence)),
      )
    })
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
        {option('custom', <CalendarClock />, 'Date, time and reminders…', false, schedule)}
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
