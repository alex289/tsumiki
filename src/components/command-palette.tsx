import { Autocomplete } from '@base-ui/react/autocomplete'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import {
  BarChart3,
  Bell,
  CalendarClock,
  CalendarDays,
  CircleCheck,
  CircleDot,
  CircleUserRound,
  FileText,
  FolderInput,
  Inbox,
  ListFilter,
  MessageSquare,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Settings,
  SignalHigh,
  SquareCheck,
  SunMoon,
  Keyboard,
  ListChecks,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { searchContent } from '../lib/search-api'
import type { SearchHit } from '../server/domain/search'
import { fieldKeys, isClosed, useItemActions, type Item } from './item-actions'
import { rowOf, useSelection } from './selection'
import { ProjectTile, useProject, useProjectTarget } from './projects'
import { Button } from './ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from './ui/dialog'
import { Kbd } from './ui/kbd'

type Path = '/' | '/inbox' | '/board' | '/issues' | '/docs' | '/settings' | '/stats'
type Option = {
  id: string
  label: string
  icon: ReactNode
  context?: string
  snippet?: string
  keys?: string
} & (
  | { run: () => void }
  | {
      to: Path
      search?: { project?: string; doc?: string; issue?: string; saved?: string }
      hash?: string
    }
)
type Group = { label: string; items: Option[] }

const icon = (Icon: LucideIcon) => <Icon size={16} className="shrink-0 text-subtle" />
const fields: { field: keyof typeof fieldKeys; label: string; icon: LucideIcon }[] = [
  { field: 'status', label: 'Change status…', icon: CircleDot },
  { field: 'assignee', label: 'Assign to…', icon: CircleUserRound },
  { field: 'due', label: 'Set due date…', icon: CalendarDays },
  { field: 'snooze', label: 'Snooze…', icon: Moon },
  { field: 'priority', label: 'Set priority…', icon: SignalHigh },
  { field: 'project', label: 'Move to project…', icon: FolderInput },
]

export function CommandPalette({
  item,
  create,
  toggleTheme,
  toggleSidebar,
  showShortcuts,
  close,
}: {
  // The item that was selected when the palette opened.
  item?: Item
  create: (text: string) => void
  toggleTheme: () => void
  toggleSidebar: () => void
  showShortcuts: () => void
  close: () => void
}) {
  const { account, shell } = useProject()
  const projectTarget = useProjectTarget()
  const { issue: page, peek, todo } = useSearch({ from: '__root__' })
  const { complete, completion, locked, openMenu, statusesOf } = useItemActions()
  const { active, possible, chosen, start } = useSelection()
  const navigate = useNavigate()
  const workspaceId = account.active.id
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  // Enter was pressed before the results arrived. It opens the first one instead of creating.
  const queued = useRef(false)
  const [result, setResult] = useState<{ query: string; hits: SearchHit[]; failed?: boolean }>()
  const query = value.trim()
  const openFirst = useEffectEvent((hits: SearchHit[]) => {
    queued.current = false
    if (!hits.length) return
    const option = hitOption(hits[0])
    close()
    if ('run' in option) window.setTimeout(option.run)
    else void navigate({ to: option.to, search: option.search ?? {}, hash: option.hash })
  })
  useEffect(() => {
    if (!query) return
    let valid = true
    const timer = window.setTimeout(async () => {
      try {
        const hits = await searchContent({ data: { workspaceId, query } })
        if (!valid) return
        setResult({ query, hits })
        if (queued.current) openFirst(hits)
      } catch {
        if (valid) setResult({ query, hits: [], failed: true })
      }
    }, 150)
    return () => {
      valid = false
      window.clearTimeout(timer)
    }
  }, [query, workspaceId])
  const pending = !!query && result?.query !== query
  const failed = !!query && !pending && result?.failed
  const projectName = (id: string | null) => shell?.projects.find((p) => p.id === id)?.name

  function hitOption(hit: SearchHit): Option {
    const project = hit.projectId ?? undefined
    const kind =
      hit.kind === 'comment' ? 'Comment' : hit.kind === 'doc' ? 'Doc' : project ? 'Issue' : 'Todo'
    const name = projectName(hit.projectId)
    const shared = {
      id: hit.id,
      label: hit.key ? hit.key + ' · ' + hit.title : hit.title,
      icon: icon(
        { Doc: FileText, Comment: MessageSquare, Issue: CircleDot, Todo: SquareCheck }[kind],
      ),
      context: name ? kind + ' · ' + name : kind,
      snippet: hit.snippet,
    }
    if (hit.kind === 'doc')
      return { ...shared, to: '/docs' as const, search: { project, doc: hit.id } }
    // A comment opens on the full page, which scrolls to it.
    if (hit.kind === 'comment' || (project && page))
      return {
        ...shared,
        to: '/issues' as const,
        search: { project, issue: hit.issueId ?? hit.id },
        hash: hit.kind === 'comment' ? 'comment-' + hit.id : undefined,
      }
    return {
      ...shared,
      run: () => {
        // Shortcuts belong to what just opened, not to the row that was focused before.
        const row = rowOf(hit.id)
        if (row) row.focus()
        else if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        void navigate({
          to: '.',
          search: (old) => ({
            ...old,
            issue: undefined,
            peek: project ? hit.id : undefined,
            todo: project ? undefined : hit.id,
          }),
          replace: !!(peek ?? todo),
          resetScroll: false,
        })
      },
    }
  }

  const project = shell?.current
  const actions: Option[] = []
  // The actions apply to the selected rows, or else to the item that is open or focused.
  if (chosen.length) {
    const { closed, changed } = completion(chosen)
    if (changed.length)
      actions.push({
        id: 'complete',
        label: closed ? 'Reopen' : 'Mark as done',
        icon: icon(CircleCheck),
        keys: 'X',
        run: () => void complete(chosen),
      })
    actions.push(
      ...fields
        .filter(({ field }) => field !== 'project' || chosen.some((i) => !i.projectId))
        .map(({ field, label, icon: Icon }) => ({
          id: field,
          label,
          icon: icon(Icon),
          keys: fieldKeys[field],
          run: () => openMenu(field, chosen),
        })),
    )
  } else if (!active && item && !locked(item)) {
    if (!locked(item, item.projectId ? 'status' : undefined))
      actions.push({
        id: 'complete',
        label: isClosed(item, statusesOf(item)) ? 'Reopen' : 'Mark as done',
        icon: icon(CircleCheck),
        keys: 'X',
        run: () => void complete(item),
      })
    for (const { field, label, icon: Icon } of fields)
      if (!locked(item, field) && (field !== 'project' || shell?.projects.length))
        actions.push({
          id: field,
          label,
          icon: icon(Icon),
          keys: fieldKeys[field],
          run: () => openMenu(field, item),
        })
    actions.push({
      id: 'schedule',
      label: 'Set reminders…',
      icon: icon(CalendarClock),
      run: () => openMenu('schedule', item),
    })
  }
  const groups: Group[] = [
    {
      label: chosen.length
        ? chosen.length + ' selected'
        : item
          ? (item.key ? item.key + ' · ' : '') + item.title
          : '',
      items: actions,
    },
    {
      label: 'Create',
      items: [
        {
          id: 'new',
          label: query ? 'Create “' + query + '”' : 'New issue or todo',
          icon: icon(Plus),
          keys: 'C',
          run: () => create(query),
        },
      ],
    },
    {
      label: 'Go to',
      items: [
        { id: 'work', label: 'My work', icon: icon(CircleCheck), keys: 'G W', to: '/' as const },
        { id: 'inbox', label: 'Inbox', icon: icon(Inbox), keys: 'G I', to: '/inbox' as const },
        ...(shell?.pins ?? []).map((pin) => ({
          id: pin.id,
          label: pin.title,
          icon: icon(pin.kind === 'doc' ? FileText : ListFilter),
          context: 'Pinned · ' + projectName(pin.projectId),
          ...pinTarget(pin),
        })),
        ...(shell?.projects ?? []).flatMap((p, index) => [
          {
            id: p.id,
            label: p.name,
            icon: <ProjectTile id={p.id} />,
            context: 'Project · ' + p.key,
            keys: index < 9 ? 'G ' + (index + 1) : undefined,
            ...projectTarget(p.id),
          },
          // The docs of every project are one search away. The current project shows them at once.
          ...(query || p.id === project?.id
            ? [
                {
                  id: p.id + '-docs',
                  label: p.name + ' docs',
                  icon: icon(FileText),
                  to: '/docs' as const,
                  search: { project: p.id },
                },
              ]
            : []),
        ]),
        {
          id: 'stats',
          label: 'Statistics',
          icon: icon(BarChart3),
          keys: 'G S',
          to: '/stats' as const,
        },
        { id: 'settings', label: 'Settings', icon: icon(Settings), to: '/settings' as const },
        {
          id: 'reminders',
          label: 'Notification settings',
          icon: icon(Bell),
          to: '/settings' as const,
          hash: 'reminders',
        },
      ],
    },
    {
      label: 'Preferences',
      items: [
        ...(possible
          ? [
              {
                id: 'select',
                label: 'Select several items',
                icon: icon(ListChecks),
                keys: 'V',
                run: start,
              },
            ]
          : []),
        {
          id: 'theme',
          label: 'Toggle dark mode',
          icon: icon(SunMoon),
          keys: '⇧ D',
          run: toggleTheme,
        },
        {
          id: 'sidebar',
          label: 'Toggle sidebar',
          icon: icon(PanelLeft),
          keys: 'Ctrl / ⌘ B',
          run: toggleSidebar,
        },
        {
          id: 'shortcuts',
          label: 'Keyboard shortcuts',
          icon: icon(Keyboard),
          keys: '?',
          run: showShortcuts,
        },
      ],
    },
  ]
  const matches = (option: Option) =>
    (option.label + ' ' + (option.context ?? '')).toLowerCase().includes(query.toLowerCase())
  const visible = groups.map((group) => ({ ...group, items: group.items.filter(matches) }))
  if (query) {
    const [create] = visible.splice(1, 1)
    visible.push(
      { label: 'Content', items: pending ? [] : (result?.hits ?? []).map(hitOption) },
      create,
    )
  }

  const waiting =
    pending && visible.every((group) => group.label === 'Create' || !group.items.length)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={input}
        className="top-[12dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[36rem]"
      >
        <DialogTitle className="sr-only">Search and commands</DialogTitle>
        <Autocomplete.Root
          items={visible.filter((group) => group.items.length)}
          filter={null}
          value={value}
          onValueChange={(next) => {
            setValue(next)
            queued.current = false
          }}
          inline
          open
          autoHighlight="always"
          itemToStringValue={(option: Option) => option.label}
        >
          <div
            className="flex items-center gap-2 border-b px-4"
            onKeyDownCapture={(event) => {
              if (event.key !== 'Enter' || !waiting || event.nativeEvent.isComposing) return
              event.preventDefault()
              event.stopPropagation()
              queued.current = true
            }}
          >
            <Search className="size-4 text-muted-foreground" />
            <Autocomplete.Input
              ref={input}
              aria-label="Search or run a command"
              className="h-12 min-w-0 flex-1 bg-transparent outline-none"
              maxLength={512}
              placeholder="Search issues, docs and comments, or run a command…"
            />
            <DialogClose render={<Button variant="outline" size="xs" aria-label="Close" />}>
              <Kbd className="bg-transparent px-0 font-mono">Esc</Kbd>
            </DialogClose>
          </div>
          {(pending || failed) && (
            <output className="block px-4 pt-3 text-xs text-subtle">
              {failed ? 'Could not search this workspace.' : 'Searching…'}
            </output>
          )}
          <Autocomplete.List className="max-h-[60dvh] scroll-py-2 overflow-auto p-1.5">
            {(group: Group) => (
              <Autocomplete.Group key={group.label} items={group.items} className="pb-1.5">
                <Autocomplete.GroupLabel className="truncate px-2 py-1.5 text-xs font-medium text-subtle">
                  {group.label}
                </Autocomplete.GroupLabel>
                <Autocomplete.Collection>
                  {(option: Option) => (
                    <Autocomplete.Item
                      key={option.id}
                      value={option}
                      className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 data-highlighted:bg-accent"
                      onClick={() => {
                        close()
                        // The dialog returns the focus first. Menus and forms take it afterwards.
                        if ('run' in option) window.setTimeout(option.run)
                      }}
                      render={
                        'to' in option ? (
                          <Link
                            to={option.to}
                            search={option.search ?? {}}
                            hash={option.hash}
                            tabIndex={-1}
                          />
                        ) : undefined
                      }
                    >
                      {option.icon}
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate">{option.label}</span>
                        {option.snippet && (
                          <span className="truncate text-xs text-subtle">{option.snippet}</span>
                        )}
                      </span>
                      {option.context && (
                        <span className="max-w-[35%] truncate text-xs text-subtle">
                          {option.context}
                        </span>
                      )}
                      {option.keys && (
                        <Kbd aria-hidden className="max-sm:hidden">
                          {option.keys}
                        </Kbd>
                      )}
                    </Autocomplete.Item>
                  )}
                </Autocomplete.Collection>
              </Autocomplete.Group>
            )}
          </Autocomplete.List>
        </Autocomplete.Root>
      </DialogContent>
    </Dialog>
  )
}

export function pinTarget(pin: {
  kind: 'view' | 'doc'
  targetId: string
  projectId: string
  mode: string | null
}): { to: Path; search: { project: string; doc?: string; saved?: string } } {
  return pin.kind === 'doc'
    ? { to: '/docs' as const, search: { project: pin.projectId, doc: pin.targetId } }
    : {
        to: pin.mode === 'list' ? '/issues' : '/board',
        search: { project: pin.projectId, saved: pin.targetId },
      }
}
