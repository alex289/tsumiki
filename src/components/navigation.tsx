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
  UserRound,
  Moon,
  Sun,
} from 'lucide-react'
import { useEffect, useState, useRef } from 'react'
import { Button } from './ui/button'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { Dialog } from '@base-ui/react/dialog'
import mark from '../../docs/brand/tsumiki-mark.svg'
import darkMark from '../../docs/brand/tsumiki-mark-dark.svg'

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

function NavLink({ page, indented = false }: { page: Page; indented?: boolean }) {
  return (
    <Link
      to={page.to}
      activeOptions={{ exact: true }}
      className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-secondary-foreground hover:bg-accent hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-foreground aria-[current=page]:font-medium"
    >
      {!indented && <page.icon size={16} aria-hidden />}
      {page.label}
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

export function Navigation() {
  const hydrated = useHydrated()
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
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
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-5 overflow-y-auto border-r bg-muted px-3 py-4 md:flex">
        <Link
          to="/"
          className="flex items-center gap-2 px-2.5 py-1 text-lg font-semibold tracking-[-0.03em]"
        >
          <img src={mark} width={22} height={22} className="dark:hidden" alt="" />
          <img src={darkMark} width={22} height={22} className="hidden dark:block" alt="" />
          tsumiki
        </Link>
        <div className="flex min-h-11 items-center gap-2.5 rounded-md border bg-background px-2.5">
          <span className="flex size-[26px] items-center justify-center rounded-[7px] bg-border">
            <UserRound size={15} />
          </span>
          <div className="leading-tight">
            <div className="text-[13px] font-semibold">Personal</div>
            <div className="text-[11px] text-muted-foreground">Only you</div>
          </div>
        </div>
        <Button
          disabled={!hydrated}
          variant="outline"
          className="h-9 justify-start px-2.5 font-normal text-muted-foreground shadow-none"
          onClick={() => setOpen(true)}
        >
          <Search />
          Search…<kbd className="ml-auto font-mono text-xs">⌘K</kbd>
        </Button>
        <nav aria-label="General" className="grid gap-0.5">
          {general.map((page) => (
            <NavLink key={page.to} page={page} />
          ))}
        </nav>
        <nav aria-label="Projects">
          <div className="px-2.5 pb-2 text-xs font-medium text-muted-foreground">Projects</div>
          <div className="flex h-8 items-center gap-2.5 px-2.5 font-semibold">
            <span className="grid size-[18px] place-items-center rounded-[5px] bg-brand text-[10px] font-bold text-white">
              T
            </span>
            Tsumiki
          </div>
          <div className="grid gap-0.5 pl-[18px]">
            {project.map((page) => (
              <NavLink key={page.to} page={page} indented />
            ))}
          </div>
        </nav>
        <div className="mt-auto flex items-center justify-between pr-2.5">
          <NavLink page={settings} />
          <ThemeButton />
        </div>
      </aside>
      <div className="flex items-center gap-2 border-b px-4 py-2 md:hidden">
        <Link to="/" className="mr-auto flex items-center gap-2 text-base font-semibold">
          <span className="grid size-7 place-items-center rounded-md bg-brand text-sm text-white">
            T
          </span>
          Tsumiki
        </Link>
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
            to={to}
            activeOptions={{ exact: true }}
            className="flex flex-1 flex-col items-center gap-1 text-[11px] text-subtle aria-[current=page]:font-semibold aria-[current=page]:text-brand dark:aria-[current=page]:text-agent"
          >
            <Icon size={19} />
            {label}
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
                    render={<Link to={page.to} onClick={() => setOpen(false)} tabIndex={-1} />}
                  >
                    <page.icon size={16} />
                    {page.label}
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
