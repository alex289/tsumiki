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
import { useNavigate, useRouterState, useSearch } from '@tanstack/react-router'
import {
  CalendarClock,
  CalendarDays,
  Check,
  CircleUserRound,
  Clock,
  Gauge,
  Moon,
  Repeat2,
  Sun,
} from 'lucide-react'
import { providerNames, type Provider } from '../lib/connectors'
import { dueFields, dueLabel, instant, local, type Due } from '../lib/dates'
import { priorities, sizes } from '../lib/project'
import type { Frequency } from '../lib/recurrence'
import type { Rule } from '../lib/reminders'
import {
  isSnoozed,
  issueSnoozeTime,
  snoozeValue,
  type SnoozeState,
  type SnoozeValue,
} from '../lib/snooze'
import { batchLimit, type ItemCommand } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'
import { EffortEditor, LabelEditor, ScheduleEditor, SnoozeEditor } from './field-editors'
import { Avatar, Priority, StatusIcon, type Status } from './issue-badges'
import { ProjectTile, useProject } from './projects'
import { repeatItems } from './schedule'
import { rowOf, SelectionContext, useSelectionState, visibleRows } from './selection'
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

export type Item = Due &
  SnoozeState & {
    id: string
    workspaceId: string
    projectId: string | null
    key: string | null
    title: string
    statusId: string | null
    // The position in its status.
    rank: string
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
type MenuField =
  | 'status'
  | 'priority'
  | 'assignee'
  | 'due'
  | 'snooze'
  | 'project'
  | 'sizes'
  | 'repeat'
type EditorField = 'schedule' | 'snoozeCustom' | 'labels' | 'effort'
export type Field = Exclude<MenuField, 'sizes'> | Exclude<EditorField, 'snoozeCustom'>
export const fieldKeys = {
  status: 'S',
  assignee: 'A',
  due: 'D',
  snooze: 'H',
  priority: 'P',
  labels: 'L',
  project: 'M',
} satisfies Partial<Record<Field, string>>
type ShortcutField = keyof typeof fieldKeys
const fieldNames: Record<MenuField | EditorField, string> = {
  status: 'Status',
  assignee: 'Assignee',
  due: 'Due date',
  snooze: 'Snooze',
  snoozeCustom: 'Snooze until',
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
    snooze: SnoozeValue
    labels: { add: string[]; remove: string[] }
    reminders: Rule[]
    recurrence: Frequency | null
    done: boolean
  }
>
// One item, or the selected items of a list.
type Target = Item | Item[]
type Menu = {
  items: Item[]
  // Whether the items are the selected ones of a list.
  bulk: boolean
  // How many were selected. Those whose field belongs to a source are left out.
  total: number
  field: MenuField
  statuses: Status[]
  anchor: Element | null
}
type Editor = {
  items: Item[]
  bulk: boolean
  field: EditorField
  labels: ProjectView['labels']
  anchor: Element | null
  // Tells apart two openings for the same item.
  opened: number
}

const labelsOf = (item: Item) => item.labelIds ?? item.labels?.map((l) => l.id) ?? []
const several = (count: number, name = 'item') => count + ' ' + name + (count === 1 ? '' : 's')
// The form for several items starts empty and only changes what is filled in.
const blank = (items: Item[]): Item => ({
  ...items[0],
  projectId: items.find((i) => i.projectId)?.projectId ?? null,
  dueAt: null,
  dueDate: null,
  snoozedAt: null,
  snoozedUntil: null,
  reminders: [],
  recurrence: null,
  external: null,
})
// Focus returns to the control that opened the menu, or to the row when that is part of a list.
function returnFocus({ items, anchor }: { items: Item[]; anchor: Element | null }) {
  const row = items.length === 1 ? rowOf(items[0].id) : null
  const own = anchor instanceof HTMLElement && anchor.isConnected ? anchor : null
  return own && !row?.parentElement?.contains(own) ? own : (row ?? own)
}
export function isClosed(item: Item, statuses: Status[]) {
  if (!item.projectId) return !!item.completedAt
  const category = statuses.find((s) => s.id === item.statusId)?.category
  return category === 'Done' || category === 'Cancelled'
}
export function focusComment() {
  const field = document.getElementById('comment')
  field?.scrollIntoView({ block: 'center' })
  field?.focus({ preventScroll: true })
  return !!field
}
// Shortcuts stay out of the way while someone types or a dialog or menu is open.
// A closing menu holds the focus until it has faded out. Only shortcuts that leave the focus alone
// can already run then, so that quick typing is not lost.
export function shortcutsBlocked(event: KeyboardEvent, fading = false) {
  const target = event.target
  return (
    event.defaultPrevented ||
    event.isComposing ||
    event.repeat ||
    ['dialog', 'menu', 'alertdialog'].some((role) =>
      document.querySelector('[role="' + role + '"]' + (fading ? ':not([data-closed])' : '')),
    ) ||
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
  openMenu: (field: Field, target: Target, anchor?: Element | null) => void
  complete: (target: Target) => Promise<void>
  // What completing these items would do. Those that a source manages are left out.
  completion: (items: Item[]) => { closed: boolean; changed: Item[] }
  // Opens or focuses the next or previous row, like J and K.
  step: (direction: 1 | -1) => void
  closeDetails: () => void
}
const ActionsContext = createContext<Actions | null>(null)
export function useItemActions() {
  const value = useContext(ActionsContext)
  if (!value) throw new Error('Missing item actions')
  return value
}
// Makes the items on screen available to shortcuts, menus and the command palette.
// Effort can only be edited where the details of the project are known.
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
  const { account, shell, send, sendAll } = useProject()
  const { peek, todo, issue } = useSearch({ from: '__root__' })
  const navigate = useNavigate()
  const registry = useRef(new Set<Registry>())
  const undo = useRef<(() => void) | null>(null)
  // The neighbors from before a change. The change can move the row to another group or out of
  // the list, but the next row should still be the one that followed it.
  const place = useRef<{ id: string; next?: string; previous?: string }>(undefined)
  const [menu, setMenu] = useState<Menu>()
  const [open, setOpen] = useState(false)
  const [editor, setEditor] = useState<Editor>()
  const [editing, setEditing] = useState(false)
  // The labels that were clicked since the editor opened. All others stay as they are.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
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
      if (field === 'snooze' && !item.projectId && item.completedAt)
        return 'Completed todos cannot be snoozed.'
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
  const page = useRouterState({ select: (s) => s.location.pathname + s.location.search.project })
  const selection = useSelectionState(page)
  const { active: selecting, chosen, clear } = selection
  const lastRow = useRef<string>(undefined)
  // Whoever leaves the page or picks a row themselves starts from there.
  useEffect(() => {
    place.current = undefined
  }, [page])
  useEffect(() => {
    const forget = (event: Event) => {
      const row = event.target instanceof Element && event.target.closest('main [data-item]')
      if (!row) return
      lastRow.current = row.getAttribute('data-item')!
      if (event.type === 'pointerdown' || row.getAttribute('data-item') !== place.current?.id)
        place.current = undefined
    }
    document.addEventListener('focusin', forget)
    document.addEventListener('pointerdown', forget)
    return () => {
      document.removeEventListener('focusin', forget)
      document.removeEventListener('pointerdown', forget)
    }
  }, [])
  const holdPlace = useCallback((id: string) => {
    if (place.current?.id === id) return
    const rows = visibleRows()
    const index = rows.findIndex((row) => row.dataset.item === id)
    if (index < 0) return
    place.current = {
      id,
      next: rows[index + 1]?.dataset.item,
      previous: rows[index - 1]?.dataset.item,
    }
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
    async (
      target: Target,
      fields: Changes | ((item: Item) => Changes),
      message: string,
      undoable = true,
    ) => {
      const items = [target].flat()
      const save = (item: Item, values: Changes, undoing = {}): ItemCommand => {
        const { statusId, labels, ...shared } = values
        if (!item.projectId)
          return { action: 'editTodo', issueId: item.id, fields: shared, labels, ...undoing }
        const { recurrence: _, done: __, ...own } = shared
        return {
          action: 'update',
          projectId: item.projectId,
          issueId: item.id,
          fields: { ...own, ...(statusId ? { statusId } : {}) },
          labels,
          ...undoing,
        }
      }
      const submit = (commands: ItemCommand[]) =>
        commands.length === 1 ? send(commands[0]) : sendAll(commands)
      const edits = items
        .map((item) => {
          const after = typeof fields === 'function' ? fields(item) : fields
          const { labels, reminders, ...values } = after
          const old = { ...item, done: !!item.completedAt, snooze: snoozeValue(item) }
          const before: Changes = Object.fromEntries(
            Object.keys(values).map((key) => [key, old[key as keyof typeof old] ?? null]),
          )
          const changed =
            JSON.stringify(before) !== JSON.stringify(values) ||
            !!reminders ||
            !!(labels?.add.length || labels?.remove.length)
          // A date replaces a date with a time, and both decide about the reminders.
          if ('dueAt' in values || 'dueDate' in values)
            Object.assign(before, { dueAt: item.dueAt, dueDate: item.dueDate })
          if ('dueAt' in values || 'dueDate' in values || reminders)
            before.reminders = item.reminders
          if (labels) before.labels = { add: labels.remove, remove: labels.add }
          return { item, after, before, changed, expected: values }
        })
        .filter((edit) => edit.changed || items.length === 1)
      // Each issue returns to its old position. Nothing is undone if someone changed one since.
      const restore = () =>
        submit(
          edits.map(({ item, before, expected }) =>
            save(item, before, { expected, ...(before.statusId ? { rank: item.rank } : {}) }),
          ),
        )
      if (edits.length > batchLimit) {
        notice('Change at most ' + batchLimit + ' items at once.')
        return false
      }
      const lead = items.find((i) => i.id === lastRow.current) ?? items[0]
      holdPlace(lead.id)
      // While this is saved, Z must not take back the change before it.
      undo.current = null
      const saved =
        !edits.length ||
        (await attempt(() => submit(edits.map(({ item, after }) => save(item, after)))))
      if (saved) {
        notice(
          items.length > 1 ? message + ' · ' + several(items.length) : message,
          undoable && edits.length ? () => void attempt(restore) : undefined,
        )
        // A row that moved to another group was created again and lost the focus.
        window.setTimeout(() => {
          if (document.activeElement !== document.body) return
          const { next, previous } = place.current ?? {}
          const rows = visibleRows()
          for (const id of [lead.id, next, previous]) {
            const row = id && rows.find((r) => r.dataset.item === id)
            if (row) return row.focus({ preventScroll: true })
          }
        }, 50)
      } else place.current = undefined
      return saved
    },
    [attempt, holdPlace, notice, send, sendAll],
  )
  const completion = useCallback(
    (items: Item[]) => {
      const able = items.filter((i) => !locked(i, i.projectId ? 'status' : undefined))
      // Several items are only reopened if all of them are closed.
      const closed = !!able.length && able.every((i) => isClosed(i, statusesOf(i)))
      const next = (item: Item) =>
        statusesOf(item).find((s) => s.category === (closed ? 'Todo' : 'Done'))?.id
      const changed = able.filter(
        (i) => isClosed(i, statusesOf(i)) === closed && (!i.projectId || next(i)),
      )
      return { closed, next, changed }
    },
    [locked, statusesOf],
  )
  const complete = useCallback(
    async (target: Target) => {
      const items = [target].flat()
      const { closed, next, changed } = completion(items)
      if (!changed.length) {
        const reason = locked(items[0], items[0].projectId ? 'status' : undefined)
        if (reason) notice(reason)
        return
      }
      const saved = await change(
        changed,
        (item) => (item.projectId ? { statusId: next(item) } : { done: !closed }),
        (closed ? 'Reopened' : 'Completed') +
          (changed.length === 1 ? ' “' + changed[0].title + '”' : ''),
        // Completing a repeating todo creates the next one, which an undo would leave behind.
        closed || !changed.some((i) => i.recurrence && !i.projectId),
      )
      if (saved && Array.isArray(target)) clear()
    },
    [change, clear, completion, locked, notice],
  )
  const openMenu = useCallback(
    (field: Field, chosen: Target, anchor?: Element | null) => {
      const all = [chosen].flat()
      const bulk = Array.isArray(chosen)
      const snoozeClosed = (i: Item) => field === 'snooze' && isClosed(i, statusesOf(i))
      const items = all.filter(
        (i) => !locked(i, field === 'schedule' && all[1] ? 'due' : field) && !snoozeClosed(i),
      )
      if (!items.length)
        return notice(
          locked(all[0], field) ??
            (snoozeClosed(all[0])
              ? all[0].projectId
                ? 'Closed issues cannot be snoozed.'
                : 'Completed todos cannot be snoozed.'
              : ''),
        )
      const [item] = items
      if (
        (field === 'status' || field === 'labels') &&
        items.some((i) => i.projectId !== item.projectId)
      )
        return notice('Select items of one project to change this field.')
      // The full page has no row, so shortcuts open the menu at the field itself.
      const target =
        anchor ??
        (all.length > 1
          ? (document.activeElement?.closest('main [data-item]') ??
            document.querySelector('[data-bulk="' + field + '"]'))
          : (rowOf(item.id) ?? document.querySelector('[data-field="' + field + '"]')))
      const menu = (field: MenuField) => {
        setMenu({
          field,
          items,
          bulk,
          total: all.length,
          statuses: statusesOf(item),
          anchor: target,
        })
        setOpen(true)
      }
      const entries = [...registry.current].filter((entry) =>
        entry.items.some((i) => i.id === item.id),
      )
      if (
        field === 'effort' &&
        item.projectId &&
        entries.some((entry) => entry.effortMode === 'sizes')
      )
        return menu('sizes')
      // A todo can only repeat from a due date, so both are set together.
      if (field === 'repeat' && !item.dueAt && !item.dueDate) field = 'schedule'
      if (field !== 'schedule' && field !== 'labels' && field !== 'effort') return menu(field)
      setToggled({})
      setEditor({
        field,
        items,
        bulk,
        labels: (entries.find((entry) => entry.labels)?.labels ?? []).filter(
          (l) =>
            l.workspaceId === item.workspaceId && (!l.projectId || l.projectId === item.projectId),
        ),
        anchor: target,
        opened: ++opened.current,
      })
      setEditing(true)
    },
    [locked, notice, statusesOf],
  )
  // What an open menu or editor still applies to. A live update can take selected rows out of the
  // list in the meantime, and an undo needs the values from right before the change.
  function targets({ items, bulk }: Menu | Editor) {
    const now = bulk
      ? chosen.filter((i) => items.some((old) => old.id === i.id))
      : items.map((old) => find(old.id) ?? old)
    if (!now.length) notice('The selected items are no longer in this list.')
    return now
  }
  async function apply(
    from: Menu | Editor,
    fields: Changes | ((item: Item) => Changes),
    message: string,
  ) {
    const items = targets(from)
    return !!items.length && change(items, fields, message)
  }
  function closeEditor() {
    // A slow save must not close the editor that was opened in the meantime.
    if (editor?.opened !== opened.current) return
    setEditing(false)
    if (!editing || editor?.field !== 'labels' || !Object.keys(toggled).length) return
    const delta = (item: Item) => {
      const used = labelsOf(item)
      const ids = Object.keys(toggled)
      return {
        add: ids.filter((id) => toggled[id] && !used.includes(id)),
        remove: ids.filter((id) => !toggled[id] && used.includes(id)),
      }
    }
    const changed = targets(editor).filter((item) => {
      const { add, remove } = delta(item)
      return add.length || remove.length
    })
    if (changed.length) void change(changed, (item) => ({ labels: delta(item) }), 'Labels updated')
  }

  const selected = peek ?? todo
  const step = useCallback(
    (direction: 1 | -1) => {
      const focused = document.activeElement?.closest<HTMLElement>('main [data-item]')
      const rows = visibleRows()
      const id = focused?.dataset.item ?? selected ?? place.current?.id
      const held = place.current?.id === id ? place.current : undefined
      place.current = undefined
      const neighbor = held && (direction > 0 ? held.next : held.previous)
      const from = focused ?? (id ? rowOf(id) : null)
      const index = from ? rows.indexOf(from) : -1
      let at = neighbor ? rows.findIndex((row) => row.dataset.item === neighbor) : -1
      if (at < 0) at = index < 0 ? 0 : index + direction
      // The side panel cannot show items of other workspaces, so it skips them.
      while (selected && rows[at]?.dataset.away !== undefined) at += direction
      const next = rows[at]
      if (!next) return
      next.focus({ preventScroll: true })
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      // An open side panel follows the selection, but the page itself stays.
      if (selected) next.click()
    },
    [selected],
  )
  const closeDetails = useCallback(() => {
    void navigate({
      to: '.',
      search: (old) => ({ ...old, peek: undefined, todo: undefined }),
      replace: true,
      resetScroll: false,
    })
    if (selected) rowOf(selected)?.focus({ preventScroll: true })
  }, [navigate, selected])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const key = event.key.toLowerCase()
      if (event.metaKey || event.ctrlKey || event.altKey || shortcutsBlocked(event, key === 'z'))
        return
      if (key === 'z' && undo.current) {
        event.preventDefault()
        undo.current()
        return
      }
      const focused = document.activeElement?.closest<HTMLElement>('[data-item]')
      const rows = visibleRows()
      if (key === 'j' || key === 'k') {
        event.preventDefault()
        // With Shift, the row and the next one are added to the selection.
        const from = event.shiftKey && focused?.dataset.item
        step(key === 'j' ? 1 : -1)
        const to = document.activeElement?.closest<HTMLElement>('main [data-item]')?.dataset.item
        if (from && to && selection.possible) selection.set([from, to], true)
        return
      }
      if (key === 'escape' && selecting) {
        event.preventDefault()
        clear()
        return
      }
      if (key === 'escape' && selected) {
        event.preventDefault()
        closeDetails()
        return
      }
      if (event.shiftKey) return
      if (key === 'r' && focusComment()) {
        event.preventDefault()
        return
      }
      if (key === 'v' && selection.possible) {
        event.preventDefault()
        const id = focused?.dataset.item
        if (id) selection.toggle(id)
        else selection.start()
        return
      }
      // While rows are being selected, nothing happens to an item that is only focused.
      const item = selecting ? chosen : current()
      if (!item || (Array.isArray(item) && !item.length)) return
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
  }, [
    chosen,
    clear,
    closeDetails,
    complete,
    current,
    openMenu,
    selected,
    selecting,
    selection,
    step,
  ])

  const value = useMemo(
    () => ({
      register,
      current,
      statusesOf,
      locked,
      openMenu,
      complete,
      completion,
      step,
      closeDetails,
    }),
    [register, current, statusesOf, locked, openMenu, complete, completion, step, closeDetails],
  )
  return (
    <ActionsContext value={value}>
      <SelectionContext value={selection}>{children}</SelectionContext>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuContent
          anchor={menu?.anchor}
          className={menu?.field === 'snooze' ? 'w-72' : 'w-60'}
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
              change={(fields, message) => void apply(menu, fields, message)}
              schedule={() => {
                const items = targets(menu)
                if (!items.length) return
                handOff.current = true
                openMenu('schedule', menu.bulk ? items : items[0], menu.anchor)
              }}
              snoozeCustom={() => {
                const items = targets(menu)
                if (!items.length) return
                handOff.current = true
                setEditor({
                  field: 'snoozeCustom',
                  items,
                  bulk: menu.bulk,
                  labels: [],
                  anchor: menu.anchor,
                  opened: ++opened.current,
                })
                setEditing(true)
              }}
              move={(project) => {
                const items = targets(menu)
                if (!items.length) return
                const [{ id }] = items
                // The todo is an issue now, so its panel has a different address.
                const follow = () => {
                  if (!todo || !items.some((i) => i.id === todo)) return
                  void navigate({
                    to: '.',
                    search: (old) => ({ ...old, todo: undefined, peek: todo }),
                    replace: true,
                  })
                }
                if (items.length > 1)
                  return void attempt(() =>
                    sendAll(
                      items.map((item) => ({
                        action: 'moveTodo',
                        issueId: item.id,
                        projectId: project.id,
                      })),
                    ),
                  ).then((done) => {
                    if (!done) return
                    follow()
                    notice('Moved to ' + project.name + ' · ' + several(items.length))
                  })
                void attempt(() =>
                  send({ action: 'moveTodo', issueId: id, projectId: project.id }),
                ).then((done) => {
                  if (!done) return
                  follow()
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
            editor?.field === 'schedule' || editor?.field === 'snoozeCustom'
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
              item={editor.items[1] ? blank(editor.items) : editor.items[0]}
              locked={!!locked(editor.items[0], 'due')}
              save={(fields) => apply(editor, fields, scheduleMessage(fields, account))}
              close={closeEditor}
            />
          )}
          {editor?.field === 'snoozeCustom' && (
            <SnoozeEditor
              key={editor.opened}
              item={editor.items[1] ? blank(editor.items) : editor.items[0]}
              save={(fields) =>
                apply(editor, fields, snoozeMessage(fields.snooze ?? null, account))
              }
              close={closeEditor}
            />
          )}
          {editor?.field === 'effort' && (
            <EffortEditor
              key={editor.opened}
              item={editor.items[0]}
              save={(fields) => apply(editor, fields, effortMessage(fields.effort))}
              close={closeEditor}
            />
          )}
          {editor?.field === 'labels' && (
            <LabelEditor
              key={editor.opened}
              item={editor.items[0]}
              labels={editor.labels}
              checked={(id) => {
                const count = editor.items.filter((i) => labelsOf(i).includes(id)).length
                return toggled[id] ?? (count > 0 && count < editor.items.length ? 'some' : !!count)
              }}
              onChange={(id, on) => setToggled((old) => ({ ...old, [id]: on }))}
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

function snoozeMessage(value: SnoozeValue, { timeZone }: { timeZone: string }, now = new Date()) {
  if (!value) return 'Unsnoozed'
  if (value === 'indefinite') return 'Snoozed indefinitely'
  return (
    'Snoozed until ' +
    dueLabel(
      { dueAt: value, dueDate: null },
      timeZone,
      local(now, timeZone).toPlainDate().toString(),
    )
  )
}

function FieldOptions({
  items,
  total,
  field,
  statuses,
  projects,
  change,
  schedule,
  snoozeCustom,
  move,
}: Menu & {
  projects: ProjectView['projects']
  change: (fields: Changes | ((item: Item) => Changes), message: string) => void
  schedule: () => void
  snoozeCustom: () => void
  move: (project: ProjectView['projects'][number]) => void
}) {
  const { account } = useProject()
  const now = useNow()
  const zone = account.timeZone
  const [item] = items
  const all = (test: (item: Item) => boolean) => items.every(test)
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
      option(
        s.id,
        <StatusIcon status={s} />,
        s.name,
        all((i) => i.statusId === s.id),
        () => change({ statusId: s.id }, 'Moved to ' + s.name),
      ),
    )
  else if (field === 'priority')
    options = priorities.map((p) =>
      option(
        p,
        <Priority value={p} />,
        p,
        all((i) => i.priority === p),
        () => change({ priority: p }, 'Priority set to ' + p),
      ),
    )
  else if (field === 'assignee')
    options = [
      option(
        'none',
        <CircleUserRound />,
        'Unassigned',
        all((i) => !i.assigneeId),
        () => change({ assigneeId: null }, 'Assignee removed'),
      ),
      ...account.members.map((m) =>
        option(
          m.userId,
          <Avatar id={m.userId} />,
          m.name,
          all((i) => i.assigneeId === m.userId),
          () => change({ assigneeId: m.userId }, 'Assigned to ' + m.name),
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
  else if (field === 'snooze') {
    const today = local(now, zone).toPlainDate().toString()
    const presets = (
      [
        ['hour', 'In 1 hour'],
        ['evening', 'This evening'],
        ['morning', 'Tomorrow morning'],
        ['nextWeek', 'Next Monday'],
      ] as const
    ).flatMap(([choice, label]) => {
      const target = issueSnoozeTime(choice, now, zone)
      return target ? [[choice, label, target] as const] : []
    })
    const anySnoozed = items.some((i) => isSnoozed(i, now))
    options = (
      <>
        {presets.map(([choice, label, target]) => {
          const hint = dueLabel({ dueAt: target, dueDate: null }, zone, today)
          return (
            <DropdownMenuItem
              key={choice}
              className="gap-2.5 p-2"
              onClick={() => change({ snooze: target }, snoozeMessage(target, account, now))}
            >
              <span className="grid w-5 shrink-0 place-items-center">
                <Clock />
              </span>
              <span className="truncate">{label}</span>
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">{hint}</span>
            </DropdownMenuItem>
          )
        })}
        {option(
          'indefinite',
          <Moon />,
          'Indefinitely',
          all((i) => snoozeValue(i, now) === 'indefinite'),
          () => change({ snooze: 'indefinite' }, snoozeMessage('indefinite', account, now)),
        )}
        <DropdownMenuSeparator />
        {option('custom', <CalendarClock />, 'Pick date and time…', false, snoozeCustom)}
        {anySnoozed && (
          <>
            <DropdownMenuSeparator />
            {option('unsnooze', <Sun />, 'Unsnooze', false, () =>
              change({ snooze: null }, snoozeMessage(null, account, now)),
            )}
          </>
        )}
      </>
    )
  } else {
    const today = local(now, zone).toPlainDate()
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
          const due = (item: Item) => {
            const { time } = dueFields(item, zone)
            return time
              ? { dueAt: instant(date, time, zone), dueDate: null }
              : { dueAt: null, dueDate: date }
          }
          const shown = items.length > 1 ? { dueAt: null, dueDate: date } : due(item)
          return option(
            label,
            <CalendarDays />,
            label,
            all((i) => dueFields(i, zone).date === date),
            () => change(due, 'Due ' + dueLabel(shown, zone, today.toString())),
          )
        })}
        {option(
          'none',
          <CalendarDays />,
          'No date',
          all((i) => !dueFields(i, zone).date),
          () => change({ dueAt: null, dueDate: null }, 'Due date removed'),
        )}
        <DropdownMenuSeparator />
        {option('custom', <CalendarClock />, 'Date, time and reminders…', false, schedule)}
      </>
    )
  }
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel className="truncate">
        {fieldNames[field]} ·{' '}
        {total === 1
          ? (item.key ?? item.title)
          : total === items.length
            ? several(total)
            : items.length + ' of ' + several(total)}
      </DropdownMenuLabel>
      {options}
    </DropdownMenuGroup>
  )
}
