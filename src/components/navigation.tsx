import { StatusSettings } from './status-settings'
import { updateAccount } from '../lib/account'
import { searchContent } from '../lib/search-api'
import type { SearchHit } from '../server/domain/search'
import { AccountMenu } from './account-menu'
import { ProjectNav, useProject } from './projects'
import { WorkspaceMenu } from './workspace-menu'
import type { Account } from '../server/domain/workspaces'
import { Link, useHydrated, useRouter } from '@tanstack/react-router'
import {
  Ellipsis,
  MessageSquare,
  Folder,
  CircleDot,
  Columns3,
  FileText,
  Inbox,
  List,
  Search,
  Settings,
  SquareCheck,
  Moon,
  Sun,
} from 'lucide-react'
import { Modal } from './ui/modal'
import { useCallback, useEffect, useState, useRef, lazy, Suspense } from 'react'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from './ui/dialog'
import { Kbd } from './ui/kbd'
import { Separator } from './ui/separator'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from './ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { Sidebar, SidebarHint, type SidebarState } from './sidebar'
import { cn } from '../lib/utils'

const CreateIssue = lazy(() => import('./issue-form').then((m) => ({ default: m.IssueForm })))
const QuickTodo = lazy(() => import('./quick-todo').then((m) => ({ default: m.QuickTodo })))
const general = [
  { to: '/my-issues', label: 'My issues', icon: CircleDot },
  { to: '/inbox', label: 'Inbox', icon: Inbox },
  { to: '/todos', label: 'Todos', icon: SquareCheck },
] as const
const project = [
  { to: '/', label: 'Board', icon: Columns3 },
  { to: '/issues', label: 'Issues', icon: List },
  { to: '/docs', label: 'Docs', icon: FileText },
] as const
const settings = { to: '/settings', label: 'Settings', icon: Settings } as const
const pages = [...general, ...project, settings]
const mobile = [project[0], general[1], general[2], project[2]]
type Page = (typeof pages)[number]

function Unread() {
  const { view } = useProject()
  if (!view?.unread) return null
  return (
    <Badge
      aria-hidden
      className="min-w-5 bg-brand px-1.5 text-[11px] leading-4 text-white md:ml-auto"
    >
      {view.unread}
    </Badge>
  )
}
function NavLink({ page, collapsed }: { page: Page; collapsed: boolean }) {
  const { view } = useProject()
  const unread = page.to === '/inbox' ? view?.unread : 0
  return (
    <SidebarHint label={collapsed && (unread ? 'Inbox · ' + unread + ' unread' : page.label)}>
      <Link
        aria-label={page.label}
        aria-description={unread ? unread + ' unread' : undefined}
        to={page.to}
        search={view?.current ? { project: view.current.id } : {}}
        activeOptions={{ exact: page.to !== settings.to, includeSearch: false }}
        className={cn(
          'group relative flex h-9 items-center gap-2.5 rounded-md text-secondary-foreground transition-colors hover:bg-accent hover:text-foreground aria-[current=page]:bg-brand/10 aria-[current=page]:font-medium aria-[current=page]:text-agent',
          collapsed ? 'justify-center' : 'px-2.5',
        )}
      >
        <page.icon
          size={16}
          aria-hidden
          className="text-subtle group-aria-[current=page]:text-brand dark:group-aria-[current=page]:text-agent"
        />
        {!collapsed && page.label}
        {!!unread &&
          (collapsed ? (
            <span
              aria-hidden
              className="absolute top-1 right-1 size-2 rounded-full bg-brand ring-2 ring-muted"
            />
          ) : (
            <Unread />
          ))}
        {!collapsed && page.to === '/todos' && (
          <Kbd aria-hidden className="ml-auto bg-transparent px-0 text-[11px]">
            Alt T
          </Kbd>
        )}
      </Link>
    </SidebarHint>
  )
}

function ThemeButton({ pending, toggle }: { pending: boolean; toggle: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            disabled={pending}
            variant="ghost"
            size="icon"
            className="text-subtle hover:bg-accent max-md:size-11"
            aria-label="Toggle dark mode"
            aria-keyshortcuts="Shift+d"
            onClick={toggle}
          />
        }
      >
        <Moon className="dark:hidden" />
        <Sun className="hidden dark:block" />
      </TooltipTrigger>
      <TooltipContent>
        Toggle dark mode <Kbd>Shift D</Kbd>
      </TooltipContent>
    </Tooltip>
  )
}

export function Navigation({ account, sidebar }: { account: Account; sidebar: SidebarState }) {
  const { view } = useProject()
  const router = useRouter()
  const { collapsed, toggle } = sidebar
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const toggleTheme = useCallback(async () => {
    if (pending) return
    setPending(true)
    setError(false)
    try {
      const theme = document.documentElement.classList.contains('dark') ? 'light' : 'dark'
      const result = await updateAccount({ data: { action: 'theme', theme } })
      if (result.error) setError(true)
      else await router.invalidate()
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }, [router, pending])
  const hydrated = useHydrated()
  const [open, setOpen] = useState(false)
  const [more, setMore] = useState(false)
  const [issue, setIssue] = useState(false)
  const projectId = view?.current?.id
  const [quick, setQuick] = useState(false)
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      const key = event.key.toLowerCase()
      const search =
        (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && key === 'k'
      if (search && open) {
        event.preventDefault()
        setOpen(false)
        return
      }
      if (document.querySelector('[role="dialog"],[role="menu"],[role="alertdialog"]')) return
      if (search) {
        // Handle before CodeMirror can interpret Ctrl+K as delete-to-end-of-line.
        event.preventDefault()
        event.stopPropagation()
        setOpen(true)
        return
      }
      const target = event.target
      const editing =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest(
            'input,textarea,select,[role="textbox"],[role="combobox"],[role="listbox"]',
          ))
      if (event.metaKey || event.ctrlKey) {
        if (
          !editing &&
          key === 'b' &&
          !event.altKey &&
          !event.shiftKey &&
          matchMedia('(min-width: 48rem)').matches
        ) {
          event.preventDefault()
          toggle()
        }
        return
      }
      if (event.altKey && !event.shiftKey && event.code === 'KeyT') {
        event.preventDefault()
        setQuick(true)
        return
      }
      if (event.altKey || editing) return
      if (event.shiftKey && key === 'd') {
        event.preventDefault()
        void toggleTheme()
      } else if (projectId && !event.shiftKey && key === 'c') {
        event.preventDefault()
        setIssue(true)
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, projectId, toggleTheme, toggle])
  return (
    <>
      {issue && projectId && (
        <Suspense fallback={null}>
          <CreateIssue close={() => setIssue(false)} />
        </Suspense>
      )}
      {quick && (
        <Modal title="New todo" onClose={() => setQuick(false)}>
          <div className="p-4">
            <Suspense fallback="Loading…">
              <QuickTodo close={() => setQuick(false)} />
            </Suspense>
          </div>
        </Modal>
      )}
      <Sidebar sidebar={sidebar}>
        <WorkspaceMenu account={account} collapsed={collapsed} />
        <SidebarHint
          label={
            collapsed && (
              <>
                Search <Kbd>⌘K</Kbd>
              </>
            )
          }
        >
          <Button
            disabled={!hydrated}
            variant="outline"
            aria-label="Search pages"
            aria-keyshortcuts="Control+k Meta+k"
            className={cn(
              'h-9 text-muted-foreground shadow-none',
              collapsed ? 'px-0' : 'justify-start px-2.5 font-normal',
            )}
            onClick={() => setOpen(true)}
          >
            <Search />
            {!collapsed && (
              <>
                Search…
                <Kbd aria-hidden className="ml-auto bg-transparent px-0 font-mono">
                  ⌘K
                </Kbd>
              </>
            )}
          </Button>
        </SidebarHint>
        <nav aria-label="General" className="mt-1 grid gap-0.5">
          {general.map((page) => (
            <NavLink key={page.to} page={page} collapsed={collapsed} />
          ))}
        </nav>
        <Separator />
        <ProjectNav collapsed={collapsed}>
          {project.map((page) => (
            <NavLink key={page.to} page={page} collapsed={collapsed} />
          ))}
        </ProjectNav>
        <div className="mt-auto grid min-w-0 gap-2 pt-3">
          <NavLink page={settings} collapsed={collapsed} />
          <div
            className={cn(
              'flex min-w-0 items-center gap-1 border-t pt-2',
              collapsed && 'flex-col-reverse',
            )}
          >
            <AccountMenu collapsed={collapsed} />
            <ThemeButton pending={!hydrated || pending} toggle={toggleTheme} />
          </div>
        </div>
      </Sidebar>
      <div className="flex h-16 items-center pr-2 pl-4 md:hidden">
        <WorkspaceMenu account={account} mobile />
        <Button
          className="size-11"
          disabled={!hydrated}
          variant="ghost"
          size="icon"
          aria-label="Search pages"
          aria-keyshortcuts="Control+k Meta+k"
          onClick={() => setOpen(true)}
        >
          <Search />
        </Button>
        <ThemeButton pending={!hydrated || pending} toggle={toggleTheme} />
      </div>
      {error && (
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
        {mobile.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            search={view?.current ? { project: view.current.id } : {}}
            to={to}
            activeOptions={{ exact: true, includeSearch: false }}
            className="flex flex-1 flex-col items-center justify-center gap-1 text-[11px] text-subtle aria-[current=page]:font-semibold aria-[current=page]:text-brand dark:aria-[current=page]:text-agent"
          >
            <span className="relative">
              <Icon size={21} />
              {to === '/inbox' && (
                <span className="absolute -top-1 -right-3">
                  <Unread />
                </span>
              )}
            </span>
            {label}
          </Link>
        ))}
        <button
          className="flex flex-1 flex-col items-center justify-center gap-1 text-[11px] text-subtle"
          onClick={() => setMore(true)}
          aria-expanded={more}
        >
          <Ellipsis size={21} />
          More
        </button>
      </nav>
      <Sheet open={more} onOpenChange={setMore}>
        <SheetContent
          side="bottom"
          className="gap-1 rounded-t-xl px-4 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))]"
        >
          <SheetHeader className="px-2 py-2">
            <SheetTitle>More</SheetTitle>
          </SheetHeader>
          {[general[0], project[1], settings].map(({ to, icon: Icon, label }) => (
            <Link
              className="flex h-12 items-center gap-3 rounded-md px-2 hover:bg-accent"
              key={to}
              to={to}
              search={view?.current ? { project: view.current.id } : {}}
              onClick={() => setMore(false)}
            >
              <Icon size={18} />
              {label}
            </Link>
          ))}
          {view?.current && view.canManage && (
            <>
              <Separator className="my-1" />
              <div className="flex items-center justify-between px-2 py-2">
                Project statuses
                <StatusSettings />
              </div>
            </>
          )}
          <Separator />
          <AccountMenu onNavigate={() => setMore(false)} />
        </SheetContent>
      </Sheet>
      {open && <CommandPalette close={() => setOpen(false)} />}
    </>
  )
}

type Option = {
  id: string
  label: string
  icon: Page['icon']
  to: Page['to']
  search: { project?: string; doc?: string; issue?: string; todo?: string }
  hash?: string
  context?: string
  snippet?: string
}
function CommandPalette({ close }: { close: () => void }) {
  const { account, view } = useProject()
  const workspaceId = account.active.id
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [result, setResult] = useState<{ query: string; hits: SearchHit[]; failed?: boolean }>()
  const query = value.trim()
  useEffect(() => {
    if (!query) return
    let valid = true
    const timer = window.setTimeout(async () => {
      try {
        const hits = await searchContent({ data: { workspaceId, query } })
        if (valid) setResult({ query, hits })
      } catch {
        if (valid) setResult({ query, hits: [], failed: true })
      }
    }, 150)
    return () => {
      valid = false
      window.clearTimeout(timer)
    }
  }, [query, workspaceId])
  const matches = (text: string) => text.toLowerCase().includes(query.toLowerCase())
  const entries: Option[] = pages
    .filter((page) => matches(page.label))
    .map((page) => ({
      ...page,
      id: page.to,
      search: view?.current ? { project: view.current.id } : {},
    }))
  for (const project of view?.projects ?? []) {
    if (matches(project.key + ' ' + project.name))
      entries.push({
        id: project.id,
        label: project.name,
        icon: Folder,
        context: 'Project · ' + project.key,
        to: '/',
        search: { project: project.id },
      })
  }
  const pending = !!query && result?.query !== query
  const failed = !!query && !pending && result?.failed
  if (query && !pending)
    for (const hit of result?.hits ?? []) {
      const project = hit.projectId ?? undefined
      const name = view?.projects.find((p) => p.id === project)?.name
      const kind =
        hit.kind === 'comment' ? 'Comment' : hit.kind === 'doc' ? 'Doc' : project ? 'Issue' : 'Todo'
      const option: Option = {
        id: hit.id,
        label: hit.key ? hit.key + ' · ' + hit.title : hit.title,
        icon:
          hit.kind === 'doc'
            ? FileText
            : hit.kind === 'comment'
              ? MessageSquare
              : project
                ? CircleDot
                : SquareCheck,
        context: name ? kind + ' · ' + name : kind,
        snippet: hit.snippet,
        to: hit.kind === 'doc' ? '/docs' : project ? '/issues' : '/todos',
        search:
          hit.kind === 'doc'
            ? { project, doc: hit.id }
            : project
              ? { project, issue: hit.issueId ?? undefined }
              : { todo: hit.id },
        hash: hit.kind === 'comment' ? 'comment-' + hit.id : undefined,
      }
      entries.push(option)
    }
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
        className="top-[15dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[36rem]"
      >
        <DialogTitle className="sr-only">Search pages</DialogTitle>
        <Autocomplete.Root
          items={entries}
          filter={null}
          value={value}
          onValueChange={setValue}
          inline
          open
          autoHighlight="always"
          itemToStringValue={(item) => item.label}
        >
          <div className="flex items-center gap-2 border-b px-4">
            <Search className="size-4 text-muted-foreground" />
            <Autocomplete.Input
              ref={input}
              aria-label="Search pages"
              className="h-12 min-w-0 flex-1 bg-transparent outline-none"
              maxLength={512}
              placeholder="Search docs, issues, comments, or pages…"
            />
            <DialogClose render={<Button variant="outline" size="xs" aria-label="Close" />}>
              <Kbd className="bg-transparent px-0 font-mono">Esc</Kbd>
            </DialogClose>
          </div>
          {pending || failed ? (
            <output className="block p-3 text-xs text-subtle">
              {failed ? 'Could not search this workspace.' : 'Searching…'}
            </output>
          ) : (
            <Autocomplete.Empty className="py-6 text-center text-subtle empty:hidden">
              No results
            </Autocomplete.Empty>
          )}
          <Autocomplete.List className="max-h-[55dvh] overflow-auto p-1">
            {(item: Option) => (
              <Autocomplete.Item
                key={item.id}
                value={item}
                className="flex cursor-pointer items-center gap-2 rounded-md p-2 data-highlighted:bg-accent"
                render={
                  <Link
                    to={item.to}
                    search={item.search}
                    hash={item.hash}
                    onClick={close}
                    tabIndex={-1}
                  />
                }
              >
                <item.icon size={16} className="shrink-0 text-subtle" />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate">{item.label}</span>
                  {item.snippet && (
                    <span className="truncate text-xs text-subtle">{item.snippet}</span>
                  )}
                </span>
                {item.context && (
                  <span className="max-w-[35%] truncate text-xs text-subtle">{item.context}</span>
                )}
                {item.id === '/todos' && (
                  <Kbd aria-hidden className="ml-auto bg-transparent px-0 text-[11px]">
                    Alt T
                  </Kbd>
                )}
              </Autocomplete.Item>
            )}
          </Autocomplete.List>
        </Autocomplete.Root>
      </DialogContent>
    </Dialog>
  )
}
