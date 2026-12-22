import { StatusSettings } from './status-settings'
import { updateAccount } from '../lib/account'
import { searchContent } from '../lib/search-api'
import type { SearchHit } from '../server/domain/search'
import { DocTree } from './doc-tree'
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
import { useEffect, useState, useRef, lazy, Suspense } from 'react'
import { Avatar, AvatarFallback } from './ui/avatar'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from './ui/dialog'
import { Kbd } from './ui/kbd'
import { Separator } from './ui/separator'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from './ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { Autocomplete } from '@base-ui/react/autocomplete'
import mark from '../../docs/brand/tsumiki-mark.svg'
import darkMark from '../../docs/brand/tsumiki-mark-dark.svg'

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
function NavLink({ page, indented = false }: { page: Page; indented?: boolean }) {
  const { view } = useProject()
  return (
    <Link
      to={page.to}
      search={view?.current ? { project: view.current.id } : {}}
      activeOptions={{ exact: true, includeSearch: false }}
      className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-secondary-foreground hover:bg-accent hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground"
    >
      {!indented && <page.icon size={16} aria-hidden />}
      {page.label}
      {page.to === '/inbox' && <Unread />}
      {page.to === '/todos' && (
        <Kbd aria-hidden className="ml-auto bg-transparent px-0 text-[11px]">
          Alt T
        </Kbd>
      )}
    </Link>
  )
}

function ThemeButton() {
  const hydrated = useHydrated()
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              disabled={!hydrated || pending}
              variant="outline"
              size="icon-sm"
              className="max-md:size-11 max-md:border-0 max-md:bg-transparent"
              aria-label="Toggle dark mode"
              onClick={async () => {
                setPending(true)
                setError(false)
                try {
                  const theme = document.documentElement.classList.contains('dark')
                    ? 'light'
                    : 'dark'
                  const result = await updateAccount({ data: { action: 'theme', theme } })
                  if (result.error) setError(true)
                  else await router.invalidate()
                } catch {
                  setError(true)
                } finally {
                  setPending(false)
                }
              }}
            />
          }
        >
          <Moon className="dark:hidden" />
          <Sun className="hidden dark:block" />
        </TooltipTrigger>
        <TooltipContent>Toggle dark mode</TooltipContent>
      </Tooltip>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          Could not save theme.
        </p>
      )}
    </>
  )
}

export function Navigation({ account }: { account: Account }) {
  const { view } = useProject()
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
      if (event.metaKey || event.ctrlKey || event.shiftKey) return
      if (event.altKey && event.code === 'KeyT') {
        event.preventDefault()
        setQuick(true)
        return
      }
      if (!projectId || event.altKey || key !== 'c') return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest(
            'input,textarea,select,[role="textbox"],[role="combobox"],[role="listbox"]',
          ))
      )
        return
      event.preventDefault()
      setIssue(true)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, projectId])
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
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-5 overflow-y-auto border-r bg-muted px-3 py-4 md:flex">
        <Link
          to="/"
          className="flex items-center gap-2 px-2.5 py-1 text-lg font-semibold tracking-[-0.03em]"
        >
          <img src={mark} width={22} height={22} className="dark:hidden" alt="" />
          <img src={darkMark} width={22} height={22} className="hidden dark:block" alt="" />
          tsumiki
        </Link>
        <WorkspaceMenu account={account} />
        <Button
          disabled={!hydrated}
          variant="outline"
          aria-keyshortcuts="Control+k Meta+k"
          className="h-9 justify-start px-2.5 font-normal text-muted-foreground shadow-none"
          onClick={() => setOpen(true)}
        >
          <Search />
          Search…
          <Kbd aria-hidden className="ml-auto bg-transparent px-0 font-mono">
            ⌘K
          </Kbd>
        </Button>
        <nav aria-label="General" className="grid gap-0.5">
          {general.map((page) => (
            <NavLink key={page.to} page={page} />
          ))}
        </nav>
        <ProjectNav>
          <div className="grid gap-0.5 pl-[18px]">
            {project.map((page) => (
              <NavLink key={page.to} page={page} indented />
            ))}
          </div>
        </ProjectNav>
        {view?.library && (
          <div className="min-h-24 overflow-auto">
            <DocTree />
          </div>
        )}
        <div className="mt-auto grid gap-1">
          <NavLink page={settings} />
          <div className="flex items-center gap-2.5 px-2.5 py-1">
            <Avatar size="sm" className="size-[22px]">
              <AvatarFallback className="bg-border text-[10px] font-semibold text-foreground">
                {account.name.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="flex-1 truncate">{account.name}</span>
            <ThemeButton />
          </div>
        </div>
      </aside>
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
        <ThemeButton />
      </div>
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
