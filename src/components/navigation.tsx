import {
  Link,
  useHydrated,
  useNavigate,
  useRouter,
  useRouterState,
  useSearch,
} from '@tanstack/react-router'
import {
  CircleCheck,
  FileText,
  FolderKanban,
  Inbox,
  ListFilter,
  Plus,
  Search,
  type LucideIcon,
} from 'lucide-react'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { updateAccount } from '../lib/account'
import type { Account } from '../server/domain/workspaces'
import { AccountMenu } from './account-menu'
import { CommandPalette, pinTarget } from './command-palette'
import { shortcutsBlocked, useItemActions, type Item } from './item-actions'
import { ProjectTile, useProject, useProjectTarget, useSwitchProject } from './projects'
import { Shortcuts } from './shortcuts'
import { Sidebar, SidebarHint, type SidebarState } from './sidebar'
import { Badge } from './ui/badge'
import { Button, buttonVariants } from './ui/button'
import { Kbd } from './ui/kbd'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from './ui/sheet'
import { WorkspaceMenu } from './workspace-menu'
import { cn } from '../lib/utils'

const QuickEntry = lazy(() => import('./quick-entry').then((m) => ({ default: m.QuickEntry })))

const row =
  'group relative flex h-9 min-w-0 items-center gap-2.5 rounded-md text-secondary-foreground transition-colors hover:bg-accent hover:text-foreground aria-[current=page]:bg-brand/10 aria-[current=page]:font-medium aria-[current=page]:text-agent'

function NavLink({
  to,
  label,
  icon: Icon,
  count,
  countLabel,
  urgent,
  collapsed,
}: {
  to: '/' | '/inbox'
  label: string
  icon: LucideIcon
  count: number
  countLabel: string
  urgent?: boolean
  collapsed: boolean
}) {
  return (
    <SidebarHint label={collapsed && label + (count ? ' · ' + count + ' ' + countLabel : '')}>
      <Link
        aria-label={label}
        aria-description={count ? count + ' ' + countLabel : undefined}
        to={to}
        activeOptions={{ exact: true, includeSearch: false }}
        className={cn(row, collapsed ? 'justify-center' : 'px-2.5')}
      >
        <Icon
          size={16}
          aria-hidden
          className="shrink-0 text-subtle group-aria-[current=page]:text-brand dark:group-aria-[current=page]:text-agent"
        />
        {!collapsed && label}
        {!!count &&
          (collapsed ? (
            <span
              aria-hidden
              className={cn(
                'absolute top-1 right-1 size-2 rounded-full ring-2 ring-muted',
                urgent ? 'bg-brand' : 'bg-muted-foreground',
              )}
            />
          ) : urgent ? (
            <CountBadge count={count} className="ml-auto" />
          ) : (
            <span aria-hidden className="ml-auto text-xs text-muted-foreground">
              {count}
            </span>
          ))}
      </Link>
    </SidebarHint>
  )
}
function CountBadge({ count, className }: { count: number; className?: string }) {
  return (
    <Badge
      aria-hidden
      className={cn('min-w-5 bg-brand px-1.5 text-[11px] leading-4 text-white', className)}
    >
      {count}
    </Badge>
  )
}

function Section({
  label,
  collapsed,
  action,
  children,
}: {
  label: string
  collapsed?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <nav aria-label={label} className={cn('grid gap-0.5', collapsed && 'border-t pt-2')}>
      {!collapsed && (
        <div className="flex h-7 items-center justify-between pr-1 pl-2.5">
          <h2 className="text-xs font-medium text-subtle">{label}</h2>
          {action}
        </div>
      )}
      {children}
    </nav>
  )
}

const pinIcons = { doc: FileText, view: ListFilter }

function Pins({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { shell } = useProject()
  if (!shell?.pins.length) return null
  return (
    <Section label="Pinned" collapsed={collapsed}>
      {shell.pins.map((pin) => {
        const Icon = pinIcons[pin.kind]
        const project = shell.projects.find((p) => p.id === pin.projectId)?.name
        return (
          <SidebarHint key={pin.id} label={collapsed && pin.title + ' · ' + project}>
            <Link
              {...pinTarget(pin)}
              aria-label={pin.title}
              title={collapsed ? undefined : pin.title + ' · ' + project}
              onClick={onNavigate}
              className={cn(row, collapsed ? 'justify-center' : 'px-2.5')}
            >
              <Icon size={16} aria-hidden className="shrink-0 text-subtle" />
              {!collapsed && <span className="truncate">{pin.title}</span>}
            </Link>
          </SidebarHint>
        )
      })}
    </Section>
  )
}

function Projects({
  collapsed = false,
  mobile = false,
  create,
  onNavigate,
}: {
  collapsed?: boolean
  mobile?: boolean
  create: (projectId: string) => void
  onNavigate?: () => void
}) {
  const { shell, createProject } = useProject()
  const search = useSearch({ from: '__root__' })
  const path = useRouterState({ select: (s) => s.location.pathname })
  const target = useProjectTarget()
  const onPage = ['/board', '/issues', '/docs'].includes(path)
  const pinned = shell?.pins.some((p) => p.targetId === (search.doc ?? search.saved))
  return (
    <Section
      label="Projects"
      collapsed={collapsed}
      action={
        shell?.canManage && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="New project"
            title="New project"
            className="text-subtle hover:bg-accent max-md:size-10"
            onClick={() => {
              onNavigate?.()
              createProject()
            }}
          >
            <Plus />
          </Button>
        )
      }
    >
      {shell && !shell.projects.length && !collapsed && (
        <p className="px-2.5 py-1 text-xs text-subtle">
          {shell.canManage ? 'Create your first project.' : 'No projects yet.'}
        </p>
      )}
      {shell?.projects.map((p) => {
        const count = shell.openIssues[p.id] ?? 0
        return (
          <div key={p.id} className="group/project relative min-w-0">
            <SidebarHint label={collapsed && p.name}>
              <Link
                {...target(p.id)}
                aria-label={p.name}
                aria-description={count + (count === 1 ? ' open issue' : ' open issues')}
                // The pin is the more precise match when both lead to this page.
                activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }}
                aria-current={
                  onPage && (search.project ?? shell.current?.id) === p.id && !pinned
                    ? 'page'
                    : undefined
                }
                onClick={onNavigate}
                className={cn(row, collapsed ? 'justify-center' : 'px-2.5')}
              >
                <ProjectTile id={p.id} />
                {!collapsed && (
                  <>
                    <span className="truncate">{p.name}</span>
                    {!!count && (
                      <span
                        aria-hidden
                        className={cn(
                          'ml-auto text-xs font-normal text-muted-foreground',
                          !mobile &&
                            'group-focus-within/project:invisible group-hover/project:invisible',
                        )}
                      >
                        {count}
                      </span>
                    )}
                  </>
                )}
              </Link>
            </SidebarHint>
            {!collapsed && !mobile && (
              <span className="absolute inset-y-0 right-1 flex items-center opacity-0 group-focus-within/project:opacity-100 group-hover/project:opacity-100">
                <Link
                  to="/docs"
                  search={{ project: p.id }}
                  aria-label={'Docs of ' + p.name}
                  title="Docs"
                  className={buttonVariants({
                    variant: 'ghost',
                    size: 'icon-xs',
                    className: 'hover:bg-border',
                  })}
                >
                  <FileText />
                </Link>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="hover:bg-border"
                  aria-label={'New issue in ' + p.name}
                  title="New issue"
                  onClick={() => create(p.id)}
                >
                  <Plus />
                </Button>
              </span>
            )}
          </div>
        )
      })}
    </Section>
  )
}

export function Navigation({ account, sidebar }: { account: Account; sidebar: SidebarState }) {
  const { shell } = useProject()
  const { current } = useItemActions()
  const { project: projectId } = useSearch({ from: '__root__' })
  const router = useRouter()
  const navigate = useNavigate()
  const hydrated = useHydrated()
  const { collapsed, toggle } = sidebar
  const switchProject = useSwitchProject()
  const [themeFailed, setThemeFailed] = useState(false)
  const themePending = useRef(false)
  const toggleTheme = useCallback(async () => {
    if (themePending.current) return
    themePending.current = true
    setThemeFailed(false)
    try {
      const theme = document.documentElement.classList.contains('dark') ? 'light' : 'dark'
      const result = await updateAccount({ data: { action: 'theme', theme } })
      if (result.error) setThemeFailed(true)
      else await router.invalidate()
    } catch {
      setThemeFailed(true)
    } finally {
      themePending.current = false
    }
  }, [router])
  const [palette, setPalette] = useState<{ item?: Item }>()
  const [entry, setEntry] = useState<{ projectId?: string; text?: string }>()
  const [shortcuts, setShortcuts] = useState(false)
  const [sheet, setSheet] = useState(false)
  // When G was pressed. Event times start at 0 with every page load.
  const sequence = useRef(-Infinity)
  const openPalette = () => setPalette({ item: current() })
  const createHere = (text?: string) => setEntry({ projectId, text })

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const key = event.key.toLowerCase()
    const command = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey
    if (command && key === 'k' && !event.repeat && !event.isComposing) {
      if (palette) {
        event.preventDefault()
        setPalette(undefined)
      } else if (!document.querySelector('[role="dialog"],[role="menu"],[role="alertdialog"]')) {
        // Handle before CodeMirror can interpret Ctrl+K as delete-to-end-of-line.
        event.preventDefault()
        event.stopPropagation()
        openPalette()
      }
      return
    }
    const alt = event.altKey && !event.shiftKey && !event.metaKey && !event.ctrlKey
    if (alt && event.code === 'KeyT') {
      if (
        event.repeat ||
        document.querySelector('[role="dialog"],[role="menu"],[role="alertdialog"]')
      )
        return
      event.preventDefault()
      setEntry({})
      return
    }
    if (shortcutsBlocked(event, command && key === 'b')) return
    let run: (() => void) | undefined
    if (command) {
      if (key === 'b' && matchMedia('(min-width: 48rem)').matches) run = toggle
    } else if (event.altKey || event.metaKey || event.ctrlKey) return
    else if (event.key === '?') run = () => setShortcuts(true)
    else if (event.shiftKey) {
      if (key === 'd') run = () => void toggleTheme()
    } else if (event.timeStamp - sequence.current < 1200) {
      sequence.current = -Infinity
      const project = shell?.projects[Number(key) - 1]
      if (key === 'i') run = () => void navigate({ to: '/inbox' })
      else if (key === 'w') run = () => void navigate({ to: '/' })
      else if (key === 's') run = () => void navigate({ to: '/stats' })
      else if (project) run = () => void switchProject(project.id)
    } else if (key === 'g') run = () => void (sequence.current = event.timeStamp)
    else if (key === 'c') run = () => createHere()
    if (!run) return
    event.preventDefault()
    run()
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event)
    document.addEventListener('keydown', listener, true)
    return () => document.removeEventListener('keydown', listener, true)
  }, [])

  const bar =
    'flex flex-1 flex-col items-center justify-center gap-1 text-[11px] text-subtle aria-[current=page]:font-semibold aria-[current=page]:text-brand dark:aria-[current=page]:text-agent'
  return (
    <>
      <Sidebar
        sidebar={sidebar}
        header={<WorkspaceMenu account={account} collapsed={collapsed} />}
        footer={
          <AccountMenu
            collapsed={collapsed}
            toggleTheme={toggleTheme}
            showShortcuts={() => setShortcuts(true)}
          />
        }
      >
        <div className={cn('flex gap-1.5', collapsed && 'flex-col')}>
          <SidebarHint
            label={
              collapsed && (
                <>
                  New <Kbd>C</Kbd>
                </>
              )
            }
          >
            <Button
              disabled={!hydrated}
              aria-label="New issue or todo"
              aria-keyshortcuts="c"
              className={cn('h-9', collapsed ? 'px-0' : 'flex-1 justify-start px-2.5')}
              onClick={() => createHere()}
            >
              <Plus />
              {!collapsed && (
                <>
                  New
                  <Kbd
                    aria-hidden
                    className="ml-auto bg-primary-foreground/15 text-primary-foreground"
                  >
                    C
                  </Kbd>
                </>
              )}
            </Button>
          </SidebarHint>
          <SidebarHint
            label={
              <>
                Search and commands <Kbd>Ctrl / ⌘ K</Kbd>
              </>
            }
          >
            <Button
              disabled={!hydrated}
              variant="outline"
              aria-label="Search and commands"
              aria-keyshortcuts="Control+k Meta+k"
              className={cn('h-9 px-0 shadow-none', !collapsed && 'w-9')}
              onClick={openPalette}
            >
              <Search />
            </Button>
          </SidebarHint>
        </div>
        <nav aria-label="General" className="grid gap-0.5">
          <NavLink
            to="/inbox"
            label="Inbox"
            icon={Inbox}
            count={shell?.unread ?? 0}
            countLabel="unread"
            urgent
            collapsed={collapsed}
          />
          <NavLink
            to="/"
            label="My work"
            icon={CircleCheck}
            count={shell?.due ?? 0}
            countLabel="due"
            collapsed={collapsed}
          />
        </nav>
        <Pins collapsed={collapsed} />
        <Projects collapsed={collapsed} create={(id) => setEntry({ projectId: id })} />
      </Sidebar>
      <div className="flex h-16 items-center gap-2 border-b pr-3 pl-4 md:hidden">
        <WorkspaceMenu account={account} mobile />
        <AccountMenu mobile toggleTheme={toggleTheme} showShortcuts={() => setShortcuts(true)} />
      </div>
      {themeFailed && (
        <p
          role="alert"
          className="fixed top-3 right-3 z-50 rounded-md border bg-background p-3 text-destructive shadow-md"
        >
          Could not save theme.
        </p>
      )}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-10 flex h-[calc(68px+env(safe-area-inset-bottom))] border-t bg-background pt-1 pb-[calc(8px+env(safe-area-inset-bottom))] md:hidden"
      >
        <Link to="/inbox" activeOptions={{ exact: true, includeSearch: false }} className={bar}>
          <span className="relative">
            <Inbox size={21} />
            {!!shell?.unread && (
              <CountBadge count={shell.unread} className="absolute -top-1 -right-3" />
            )}
          </span>
          Inbox
        </Link>
        <Link to="/" activeOptions={{ exact: true, includeSearch: false }} className={bar}>
          <CircleCheck size={21} />
          My work
        </Link>
        <span className="flex flex-1 items-center justify-center">
          <Button
            disabled={!hydrated}
            aria-label="New issue or todo"
            className="size-12 rounded-2xl"
            onClick={() => createHere()}
          >
            <Plus className="size-5" />
          </Button>
        </span>
        <button
          type="button"
          disabled={!hydrated}
          className={bar}
          aria-expanded={sheet}
          onClick={() => setSheet(true)}
        >
          <FolderKanban size={21} />
          Projects
        </button>
        <button type="button" disabled={!hydrated} className={bar} onClick={openPalette}>
          <Search size={21} />
          Search
        </button>
      </nav>
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent
          side="bottom"
          className="max-h-[80dvh] gap-2 overflow-y-auto rounded-t-xl px-3 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))] [&_a]:h-11"
        >
          <SheetHeader className="px-2.5 py-2">
            <SheetTitle>Projects and pins</SheetTitle>
          </SheetHeader>
          <Pins onNavigate={() => setSheet(false)} />
          <Projects
            mobile
            create={(id) => setEntry({ projectId: id })}
            onNavigate={() => setSheet(false)}
          />
        </SheetContent>
      </Sheet>
      {palette && (
        <CommandPalette
          item={palette.item}
          create={createHere}
          toggleTheme={toggleTheme}
          toggleSidebar={toggle}
          showShortcuts={() => setShortcuts(true)}
          close={() => setPalette(undefined)}
        />
      )}
      {entry && (
        <Suspense fallback={null}>
          <QuickEntry {...entry} close={() => setEntry(undefined)} />
        </Suspense>
      )}
      {shortcuts && <Shortcuts close={() => setShortcuts(false)} />}
    </>
  )
}
