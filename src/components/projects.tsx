import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Link, useNavigate, useSearch, useRouterState } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { changeInbox, changeProject, getProject } from '../lib/project-api'
import { projectCommand, type InboxCommand, type Command } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'
import type { Account } from '../server/domain/workspaces'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Modal, fieldClass } from './ui/modal'

type ProjectContextValue = {
  account: Account
  view: ProjectView | null
  reload: () => Promise<void>
  notify: (command: InboxCommand) => Promise<void>
  send: (command: Command) => Promise<string>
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
  const revision = useRef(0)
  const reload = useCallback(async () => {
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
  useEffect(() => {
    // Refetch on connect and reconnect to cover changes made while disconnected.
    let timer = window.setTimeout(reload, 250)
    const source = new EventSource('/api/events?' + new URLSearchParams({ workspaceId }))
    source.onmessage = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(reload, 30)
    }
    return () => {
      window.clearTimeout(timer)
      source.close()
    }
  }, [reload, workspaceId])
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
      value={{ account, view, send, notify, reload, createProject: () => setCreate(true) }}
    >
      {failed && view && (
        <div role="alert" className="fixed top-2 right-2 z-50 border bg-background p-3 rounded-lg">
          Unable to load project. <Button onClick={reload}>Retry</Button>
        </div>
      )}
      {failed && !view ? (
        <section role="alert" className="mx-auto max-w-md text-center px-6 pt-[18vh]">
          <h1 className="text-xl font-semibold">Could not load your workspace</h1>
          <p className="mt-2 mb-4 text-subtle">
            Check your connection or reload to refresh your session.
          </p>
          <Button onClick={reload}>Try again</Button>
          <button className="ml-4 underline" onClick={() => location.reload()}>
            Reload
          </button>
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
        <label htmlFor="project-name" className="grid gap-1.5">
          Project name
          <Input id="project-name" name="name" required maxLength={100} placeholder="Website" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label htmlFor="project-key" className="grid gap-1.5">
            Project key
            <Input
              id="project-key"
              name="key"
              className="uppercase"
              required
              placeholder="WEB"
              pattern="[A-Za-z][A-Za-z0-9]*"
            />
          </label>
          <label className="grid gap-1.5">
            Effort mode
            <select className={fieldClass} name="effortMode">
              <option value="points">Story points</option>
              <option value="sizes">T-shirt sizes</option>
            </select>
          </label>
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
export function ProjectNav({ children }: { children: ReactNode }) {
  const { view, createProject } = useProject()
  return (
    <nav aria-label="Projects" className="min-h-0 overflow-y-auto">
      <div className="flex items-center justify-between px-2.5 py-1 text-xs font-medium text-muted-foreground">
        Projects
        {view?.canManage && (
          <Button size="icon-xs" variant="ghost" aria-label="New project" onClick={createProject}>
            <Plus />
          </Button>
        )}
      </div>
      {view?.projects.map((p) => (
        <div key={p.id}>
          <Link
            to="/"
            search={{ project: p.id }}
            className="flex h-8 items-center gap-2.5 px-2.5 font-semibold hover:bg-accent rounded-md"
          >
            <span className="grid size-[18px] shrink-0 place-items-center rounded-[5px] bg-brand text-[10px] text-white">
              {p.key[0]}
            </span>
            <span className="truncate">{p.name}</span>
          </Link>
          {view.current?.id === p.id && children}
        </div>
      ))}
      {!view?.current && children}
    </nav>
  )
}
export function ProjectStart() {
  const { view, createProject } = useProject()
  if (!view) return <output className="block p-6 text-subtle">Loading projects…</output>
  return (
    <div className="mx-auto mt-[16vh] max-w-md text-center px-5">
      <h2 className="font-semibold text-xl tracking-tight">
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
