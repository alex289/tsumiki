import { DocTree } from './doc-tree'
import { ProjectNav, useProject } from './projects'
import { WorkspaceMenu } from './workspace-menu'
import type { Account } from '../server/domain/workspaces'
import { Link, useHydrated } from '@tanstack/react-router'
import {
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
import { Button } from './ui/button'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { Dialog } from '@base-ui/react/dialog'
import mark from '../../docs/brand/tsumiki-mark.svg'
import darkMark from '../../docs/brand/tsumiki-mark-dark.svg'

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
const mobile = [project[0], general[1], general[2], project[2], settings]
type Page = (typeof pages)[number]

function Unread() {
  const { view } = useProject()
  if (!view?.unread) return null
  return (
    <span
      aria-hidden
      className="min-w-5 rounded-full bg-brand px-1.5 py-0.5 text-center text-[11px] font-medium leading-4 text-white md:ml-auto"
    >
      {view.unread}
    </span>
  )
}
function NavLink({ page, indented = false }: { page: Page; indented?: boolean }) {
  const { view } = useProject()
  return (
    <Link
      to={page.to}
      search={view?.current ? { project: view.current.id } : {}}
      activeOptions={{ exact: true, includeSearch: false }}
      className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-secondary-foreground hover:bg-accent hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-foreground aria-[current=page]:font-medium"
    >
      {!indented && <page.icon size={16} aria-hidden />}
      {page.label}
      {page.to === '/inbox' && <Unread />}
      {page.to === '/todos' && (
        <kbd aria-hidden className="ml-auto text-[11px] text-muted-foreground">
          Alt T
        </kbd>
      )}
    </Link>
  )
}

function ThemeButton() {
  const hydrated = useHydrated()
  return (
    <Button
      disabled={!hydrated}
      variant="outline"
      size="icon-sm"
      aria-label="Toggle dark mode"
      title="Toggle dark mode"
      onClick={() => {
        const dark = document.documentElement.classList.toggle('dark')
        document.cookie =
          'tsumiki-theme=' + (dark ? 'dark' : 'light') + '; Path=/; Max-Age=31536000; SameSite=Lax'
      }}
    >
      <Moon className="dark:hidden" />
      <Sun className="hidden dark:block" />
    </Button>
  )
}

export function Navigation({ account }: { account: Account }) {
  const { view } = useProject()
  const hydrated = useHydrated()
  const [open, setOpen] = useState(false)
  const [quick, setQuick] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey && event.code === 'KeyT') {
        event.preventDefault()
        setQuick(true)
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((current) => !current)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <>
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
          className="h-9 justify-start px-2.5 font-normal text-muted-foreground shadow-none"
          onClick={() => setOpen(true)}
        >
          <Search />
          Search…
          <kbd aria-hidden className="ml-auto font-mono text-xs">
            ⌘K
          </kbd>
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
            <span className="grid size-[22px] shrink-0 place-items-center rounded-full bg-border text-[10px] font-semibold">
              {account.name.slice(0, 2).toUpperCase()}
            </span>
            <span className="flex-1 truncate">{account.name}</span>
            <ThemeButton />
          </div>
        </div>
      </aside>
      <div className="flex items-center gap-2 border-b px-4 py-2 md:hidden">
        <WorkspaceMenu account={account} />
        <Button
          disabled={!hydrated}
          variant="ghost"
          size="icon"
          aria-label="Search pages"
          onClick={() => setOpen(true)}
        >
          <Search />
        </Button>
        <ThemeButton />
      </div>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-10 flex border-t bg-background pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden"
      >
        {mobile.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            search={view?.current ? { project: view.current.id } : {}}
            to={to}
            activeOptions={{ exact: true, includeSearch: false }}
            className="flex flex-1 flex-col items-center gap-1 text-[11px] text-subtle aria-[current=page]:font-semibold aria-[current=page]:text-brand dark:aria-[current=page]:text-agent"
          >
            <Icon size={19} />
            <span className="flex items-center gap-1">
              {label}
              {to === '/inbox' && <Unread />}
            </span>
          </Link>
        ))}
      </nav>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-20 bg-black/35" />
          <Dialog.Popup
            initialFocus={input}
            className="fixed top-[15dvh] left-1/2 z-30 w-[min(30rem,90vw)] -translate-x-1/2 overflow-hidden rounded-xl border bg-popover shadow-lg"
          >
            <Dialog.Title className="sr-only">Search pages</Dialog.Title>
            <Autocomplete.Root
              items={pages}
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
                  className="h-12 flex-1 outline-none"
                  placeholder="Search pages…"
                />
                <Dialog.Close
                  className="rounded-sm border px-1.5 py-0.5 font-mono text-xs text-subtle"
                  aria-label="Close"
                >
                  Esc
                </Dialog.Close>
              </div>
              <Autocomplete.Empty className="text-center text-subtle py-6 empty:hidden">
                No matching pages
              </Autocomplete.Empty>
              <Autocomplete.List className="max-h-[55dvh] overflow-auto p-1">
                {(page: Page) => (
                  <Autocomplete.Item
                    key={page.to}
                    value={page}
                    className="flex cursor-pointer items-center gap-2 rounded-md p-2 data-highlighted:bg-accent"
                    render={
                      <Link
                        to={page.to}
                        search={view?.current ? { project: view.current.id } : {}}
                        onClick={() => setOpen(false)}
                        tabIndex={-1}
                      />
                    }
                  >
                    <page.icon size={16} />
                    {page.label}
                    {page.to === '/todos' && (
                      <kbd aria-hidden className="ml-auto text-[11px] text-muted-foreground">
                        Alt T
                      </kbd>
                    )}
                  </Autocomplete.Item>
                )}
              </Autocomplete.List>
            </Autocomplete.Root>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}
