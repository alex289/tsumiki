import { SidebarHint } from './sidebar'
import { cn } from '../lib/utils'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useNavigate, useSearch, useRouterState } from '@tanstack/react-router'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from './ui/dropdown-menu'
import { Tooltip, TooltipTrigger, TooltipContent } from './ui/tooltip'
import { Check, ChevronsUpDown, Plus } from 'lucide-react'
import { loadAccount } from '../lib/account'
import { changeInbox, changeProject, getProject } from '../lib/project-api'
import { projectCommand, type InboxCommand, type Command } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'
import type { Account } from '../server/domain/workspaces'
import { Alert, AlertDescription } from './ui/alert'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

const effortModes = [
  { value: 'points', label: 'Story points' },
  { value: 'sizes', label: 'T-shirt sizes' },
]

type ProjectContextValue = {
  account: Account
  view: ProjectView | null
  reload: () => Promise<void>
  notify: (command: InboxCommand) => Promise<void>
  send: (command: Command) => Promise<string>
  saveDocumentRef: React.RefObject<(() => Promise<boolean>) | null>
  createProject: () => void
}
const ProjectContext = createContext<ProjectContextValue | null>(null)
export function useProject() {
  const value = useContext(ProjectContext)
  if (!value) throw new Error('Missing project provider')
  return value
}
export function ProjectProvider({ account, children }: { account: Account; children: ReactNode }) {
  const { project: projectId, issue: issueId, doc: docId } = useSearch({ from: '__root__' })
  const assigned = useRouterState({ select: (s) => s.location.pathname === '/my-issues' })
  const docs = useRouterState({ select: (s) => s.location.pathname === '/docs' })
  const inbox = useRouterState({ select: (s) => s.location.pathname === '/inbox' })
  const todos = useRouterState({ select: (s) => s.location.pathname === '/todos' })
  const workspaceId = account.active.id
  const [view, setView] = useState<ProjectView | null>(null)
  const [failed, setFailed] = useState(false)
  const [create, setCreate] = useState(false)
  const saveDocumentRef = useRef<(() => Promise<boolean>) | null>(null)
  const revision = useRef(0)
  const newest = useRef<Promise<void>>(undefined)
  const fetchView = useCallback(async () => {
    const n = ++revision.current
    try {
      const result = await getProject({
        data: { workspaceId, projectId, issueId, todos, inbox, docs, docId, assigned },
      })
      if (n === revision.current) {
        setView(result)
        setFailed(false)
      }
    } catch {
      if (n === revision.current) setFailed(true)
    }
  }, [workspaceId, projectId, issueId, todos, inbox, docs, docId, assigned])
  // A live update can overtake a reload. Wait for it, or forms would reopen with old values.
  const load = useCallback(async () => {
    let run = (newest.current = fetchView())
    await run
    while (run !== newest.current) await (run = newest.current)
  }, [fetchView])
  // An action may finish after navigation. It has to refresh the page that is open by then.
  const latest = useRef(load)
  useEffect(() => {
    latest.current = load
  }, [load])
  const reload = useCallback(() => latest.current(), [])
  useEffect(() => {
    // Refetch on connect and reconnect to cover changes made while disconnected.
    let timer = window.setTimeout(load, 250)
    let retry: number | undefined
    let delay = 2000
    let source: EventSource
    // Someone who lost access continues in their personal workspace.
    async function leaveIfRemoved() {
      const { account } = await loadAccount().catch(() => ({ account: null }))
      if (account && !account.workspaces.some((w) => w.id === workspaceId))
        window.location.assign('/')
    }
    function connect() {
      source = new EventSource('/api/events?' + new URLSearchParams({ workspaceId }))
      source.onmessage = () => {
        delay = 2000
        window.clearTimeout(timer)
        timer = window.setTimeout(load, 30)
      }
      // The browser only reconnects by itself after network errors, not after an error response.
      source.onerror = () => {
        if (source.readyState !== EventSource.CLOSED) return
        void leaveIfRemoved()
        retry = window.setTimeout(connect, delay)
        delay = Math.min(delay * 2, 60000)
      }
    }
    connect()
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(retry)
      source.close()
    }
  }, [load, workspaceId])
  async function notify(command: InboxCommand) {
    await changeInbox({ data: { workspaceId, command } })
    await reload()
  }
  async function send(command: Command) {
    const result = await changeProject({ data: { workspaceId, command } })
    if ('error' in result) throw new Error(result.error)
    await reload()
    return result.id
  }
  return (
    <ProjectContext
      value={{
        account,
        view,
        send,
        notify,
        reload,
        saveDocumentRef,
        createProject: () => setCreate(true),
      }}
    >
      {failed && view && (
        <Alert className="fixed top-2 right-2 z-50 w-auto shadow-md">
          <AlertDescription className="flex items-center gap-3 text-foreground">
            Unable to load project.
            <Button size="sm" onClick={reload}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {failed && !view ? (
        <section role="alert" className="mx-auto max-w-md px-6 pt-[18vh] text-center">
          <h1 className="text-xl font-semibold">Could not load your workspace</h1>
          <p className="mt-2 mb-4 text-subtle">
            Check your connection or reload to refresh your session.
          </p>
          <Button onClick={reload}>Try again</Button>
          <Button variant="link" className="ml-2" onClick={() => location.reload()}>
            Reload
          </Button>
        </section>
      ) : (
        children
      )}
      {create && <NewProject close={() => setCreate(false)} />}
    </ProjectContext>
  )
}
function NewProject({ close }: { close: () => void }) {
  const { send } = useProject()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal title="Create project" onClose={close}>
      <form
        className="grid gap-4 p-5"
        onSubmit={async (e) => {
          e.preventDefault()
          const result = projectCommand.safeParse({
            action: 'project',
            ...Object.fromEntries(new FormData(e.currentTarget)),
          })
          if (!result.success)
            return setError('Enter a name and a project key starting with a letter.')
          setBusy(true)
          try {
            const project = await send(result.data)
            close()
            await navigate({ to: '/', search: { project } })
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not create project.')
          } finally {
            setBusy(false)
          }
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="project-name">Project name</Label>
          <Input id="project-name" name="name" required maxLength={100} placeholder="Website" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="project-key">Project key</Label>
            <Input
              id="project-key"
              name="key"
              className="uppercase"
              required
              placeholder="WEB"
              pattern="[A-Za-z][A-Za-z0-9]*"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="project-effort">Effort mode</Label>
            <Select name="effortMode" defaultValue="points" items={effortModes}>
              <SelectTrigger id="project-effort" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {effortModes.map((mode) => (
                  <SelectItem key={mode.value} value={mode.value}>
                    {mode.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="justify-self-end" disabled={busy}>
          Create project
        </Button>
      </form>
    </Modal>
  )
}
export function useSwitchProject() {
  const navigate = useNavigate()
  const path = useRouterState({ select: (s) => s.location.pathname })
  return (project: string) =>
    navigate({
      to: path === '/docs' || path === '/issues' ? path : '/',
      search: { project },
    })
}

export function ProjectNav({ children, collapsed }: { children: ReactNode; collapsed: boolean }) {
  const { view, createProject } = useProject()
  const current = view?.current
  const switchProject = useSwitchProject()
  return (
    <nav aria-label="Projects" className="grid min-w-0 gap-0.5">
      {(!collapsed || (view?.canManage && !view.projects.length)) && (
        <div
          className={cn(
            'flex items-center text-xs font-medium text-muted-foreground',
            collapsed ? 'justify-center' : 'justify-between pl-2.5 pr-1',
          )}
        >
          {!collapsed && 'Project'}
          {view?.canManage && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="New project"
                    onClick={createProject}
                  />
                }
              >
                <Plus />
              </TooltipTrigger>
              <TooltipContent>New project</TooltipContent>
            </Tooltip>
          )}
        </div>
      )}
      {!!view?.projects.length && (
        <DropdownMenu>
          <SidebarHint label={collapsed && 'Project · ' + (current?.name ?? 'Select a project')}>
            <DropdownMenuTrigger
              className={cn(
                'mb-1 flex h-9 min-w-0 items-center gap-2.5 rounded-md text-left font-semibold hover:bg-accent aria-expanded:bg-accent',
                collapsed ? 'justify-center' : 'px-2.5',
              )}
              aria-label={'Switch project, ' + (current?.name ?? 'Select a project')}
            >
              {(current || collapsed) && (
                <span
                  className={cn(
                    'grid shrink-0 place-items-center bg-brand text-white',
                    collapsed
                      ? 'size-6 rounded-md text-xs'
                      : 'size-[18px] rounded-[5px] text-[10px]',
                  )}
                >
                  {current?.key[0] ?? <ChevronsUpDown size={14} />}
                </span>
              )}
              {!collapsed && (
                <>
                  <span className="flex-1 truncate">{current?.name ?? 'Select a project'}</span>
                  <ChevronsUpDown size={14} className="text-muted-foreground" />
                </>
              )}
            </DropdownMenuTrigger>
          </SidebarHint>
          <DropdownMenuContent
            side={collapsed ? 'right' : 'bottom'}
            sideOffset={collapsed ? 16 : 4}
            className="min-w-56"
          >
            {view.projects.map((p) => (
              <DropdownMenuItem
                key={p.id}
                className="gap-2 p-2"
                onClick={() => switchProject(p.id)}
              >
                <span className="font-mono text-xs text-subtle">{p.key}</span>
                <span className="truncate">{p.name}</span>
                {p.id === current?.id && <Check className="ml-auto" />}
              </DropdownMenuItem>
            ))}
            {view.canManage && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="p-2" onClick={createProject}>
                  <Plus />
                  New project
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {children}
    </nav>
  )
}
export function ProjectStart() {
  const { view, createProject } = useProject()
  if (!view) return <output className="block p-6 text-subtle">Loading projects…</output>
  return (
    <div className="mx-auto mt-[16vh] max-w-md px-5 text-center">
      <h2 className="text-xl font-semibold tracking-tight">
        {view.projects.length ? 'Select a project' : 'Your first project'}
      </h2>
      <p className="my-3 text-subtle">
        {view.projects.length
          ? 'Choose a project in this workspace.'
          : view.canManage
            ? 'Create a project to organize issues on a board.'
            : 'Ask a workspace admin to create a project.'}
      </p>
      {view.canManage && (
        <Button onClick={createProject}>
          <Plus />
          Create project
        </Button>
      )}
    </div>
  )
}
