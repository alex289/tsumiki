import { cn } from '../lib/utils'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useNavigate, useSearch, useRouterState } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { loadAccount, updateAccount } from '../lib/account'
import {
  browserNotificationHref,
  browserNotificationIcon,
  browserNotificationPath,
  browserNotificationPermission,
  formatBrowserNotification,
  getCurrentPushSubscription,
  isNotificationShown,
  markNotificationShown,
  onBrowserNotificationPreferencesChanged,
  pushNotificationsSupported,
  readPushOptInUser,
  serializePushSubscription,
  setPushDeviceSubscribed,
  showLocalNotification,
  subscribeToPush,
  unsubscribeFromPush,
  useBrowserNotificationState,
  type BrowserNotificationEntry,
} from '../lib/browser-notifications'
import { fetchBrowserNotifications, managePush } from '../lib/notification-api'
import { changeInbox, changeItems, changeProject, getProject } from '../lib/project-api'
import { projectCommand, type InboxCommand, type Command, type ItemCommand } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'
import type { Account } from '../server/domain/workspaces'
import { IconImage } from './icon-image'
import { Alert, AlertDescription } from './ui/alert'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { ListSkeleton } from './ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

const effortModes = [
  { value: 'points', label: 'Story points' },
  { value: 'sizes', label: 'T-shirt sizes' },
]

type ProjectContextValue = {
  account: Account
  view: ProjectView | null
  // The latest data for the navigation. It stays available while another project loads.
  shell: ProjectView | null
  reload: () => Promise<void>
  notify: (command: InboxCommand) => Promise<void>
  send: (command: Command) => Promise<string>
  // Saves changes to several items together, or none of them.
  sendAll: (commands: ItemCommand[]) => Promise<void>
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
  const work = useRouterState({ select: (s) => s.location.pathname === '/' })
  const docs = useRouterState({ select: (s) => s.location.pathname === '/docs' })
  const inbox = useRouterState({ select: (s) => s.location.pathname === '/inbox' })
  const workspaceId = account.active.id
  const [loaded, setLoaded] = useState<{ projectId?: string; view: ProjectView } | null>(null)
  const shell = loaded?.view ?? null
  const view = loaded && loaded.projectId === projectId ? loaded.view : null
  const [failed, setFailed] = useState(false)
  const [create, setCreate] = useState(false)
  const saveDocumentRef = useRef<(() => Promise<boolean>) | null>(null)
  const revision = useRef(0)
  const newest = useRef<Promise<void>>(undefined)
  const fetchView = useCallback(async () => {
    const n = ++revision.current
    try {
      const result = await getProject({
        data: { workspaceId, projectId, issueId, inbox, docs, docId, work },
      })
      if (n === revision.current) {
        setLoaded({ projectId, view: result })
        setFailed(false)
      }
    } catch {
      if (n === revision.current) setFailed(true)
    }
  }, [workspaceId, projectId, issueId, inbox, docs, docId, work])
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
  const { check: checkBrowserNotifications, syncPush } = useBrowserNotifications(
    workspaceId,
    account.id,
  )
  useEffect(() => {
    // Refetch on connect and reconnect to cover changes made while disconnected.
    let timer = window.setTimeout(load, 250)
    let retry: number | undefined
    let delay = 2000
    let connected = false
    let source: EventSource
    // Someone who lost access continues in their personal workspace.
    async function leaveIfRemoved() {
      const { account } = await loadAccount().catch(() => ({ account: null }))
      if (account && !account.workspaces.some((w) => w.id === workspaceId))
        window.location.assign('/')
    }
    function connect() {
      source = new EventSource('/api/events?' + new URLSearchParams({ workspaceId }))
      source.onmessage = (event) => {
        delay = 2000
        if (event.data === 'push-changed') {
          syncPush()
          return
        }
        window.clearTimeout(timer)
        timer = window.setTimeout(load, 30)
        if (event.data === 'changed' || (event.data === 'ready' && connected))
          checkBrowserNotifications()
        if (event.data === 'ready') connected = true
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
  }, [checkBrowserNotifications, load, syncPush, workspaceId])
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
  async function sendAll(commands: ItemCommand[]) {
    const result = await changeItems({ data: { workspaceId, commands } })
    if (result.error) throw new Error(result.error)
    await reload()
  }
  return (
    <ProjectContext
      value={{
        account,
        view,
        shell,
        send,
        sendAll,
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

function useBrowserNotifications(workspaceId: string, userId: string) {
  const navigate = useNavigate()
  const { active, pushSubscribed } = useBrowserNotificationState()
  const triggerRef = useRef<() => void>(() => {})
  const syncRef = useRef<() => void>(() => {})

  // Verify with the server whether this device's push subscription is registered and healthy
  // for this account. Re-register seamlessly only for the same opted-in user; unsubscribe
  // leftover subscriptions belonging to another account on a shared browser.
  useEffect(() => {
    let cancelled = false
    async function syncPushRegistration() {
      const sub = await getCurrentPushSubscription()
      if (cancelled) return
      const serialized = sub ? serializePushSubscription(sub) : null
      const optedInSameUser = readPushOptInUser() === userId
      if (!serialized) {
        if (
          optedInSameUser &&
          browserNotificationPermission() === 'granted' &&
          pushNotificationsSupported()
        ) {
          const status = await managePush({ data: { action: 'status', workspaceId } }).catch(
            () => null,
          )
          if (cancelled || !status || 'error' in status) {
            if (!cancelled) setPushDeviceSubscribed(false)
            return
          }
          const created = await subscribeToPush(status.publicKey).catch(() => null)
          if (cancelled || !created) {
            if (!cancelled) setPushDeviceSubscribed(false)
            return
          }
          const saved = await managePush({
            data: { action: 'subscribe', workspaceId, subscription: created },
          }).catch(() => null)
          if (!cancelled) {
            setPushDeviceSubscribed(
              !!(saved && !('error' in saved) && saved.registered && !saved.lastError),
            )
          }
          return
        }
        setPushDeviceSubscribed(false)
        return
      }
      const status = await managePush({
        data: { action: 'status', workspaceId, endpoint: serialized.endpoint },
      }).catch(() => null)
      if (cancelled) return
      if (!status || 'error' in status) {
        setPushDeviceSubscribed(false)
        return
      }
      if (status.registered) {
        // Suppress open-tab SSE alerts only when the push subscription has no delivery rejection.
        setPushDeviceSubscribed(!status.lastError)
        return
      }
      if (optedInSameUser && browserNotificationPermission() === 'granted') {
        // Same user after 410, pushsubscriptionchange, VAPID rotation, or re-login:
        // force a fresh browser subscription so a dead 410 endpoint is never re-registered (N-1).
        const fresh = await subscribeToPush(status.publicKey, { forceResubscribe: true }).catch(
          () => null,
        )
        if (cancelled || !fresh) {
          if (!cancelled) setPushDeviceSubscribed(false, true)
          return
        }
        const saved = await managePush({
          data: { action: 'subscribe', workspaceId, subscription: fresh },
        }).catch(() => null)
        if (!cancelled) {
          setPushDeviceSubscribed(
            !!(saved && !('error' in saved) && saved.registered && !saved.lastError),
            true,
          )
        }
        return
      }
      // Leftover subscription from another account on a shared browser: clear it locally.
      await unsubscribeFromPush().catch(() => null)
      if (!cancelled) setPushDeviceSubscribed(false)
    }
    syncRef.current = () => {
      void syncPushRegistration()
    }
    void syncPushRegistration()
    const onSwMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === 'tsumiki-push-changed') {
        void syncPushRegistration()
      }
    }
    navigator.serviceWorker?.addEventListener?.('message', onSwMessage)
    return () => {
      cancelled = true
      syncRef.current = () => {}
      navigator.serviceWorker?.removeEventListener?.('message', onSwMessage)
    }
  }, [workspaceId, userId])

  useEffect(() => {
    // When Web Push is active on this device, the service worker handles delivery directly.
    if (!active || pushSubscribed) {
      triggerRef.current = () => {}
      return
    }
    let cancelled = false
    let cursor: string | null = null
    let inFlight = false
    let pending = false

    async function openEntry(entry: BrowserNotificationEntry) {
      const target = browserNotificationPath(entry)
      if (entry.workspaceId === workspaceId || target.to === '/inbox') {
        await navigate(target)
        return
      }
      const result = await updateAccount({
        data: { action: 'switch', workspaceId: entry.workspaceId },
      })
      if (result.error) return
      location.assign(browserNotificationHref(entry))
    }

    async function initBaseline() {
      if (inFlight || cancelled) return
      inFlight = true
      try {
        const result = await fetchBrowserNotifications({ data: { workspaceId } })
        if (cancelled) return
        cursor = result.now
      } catch {
        // Retry on the next live event.
      } finally {
        inFlight = false
        if (pending && !cancelled) {
          pending = false
          void poll()
        }
      }
    }

    async function poll() {
      if (cancelled) return
      if (inFlight) {
        pending = true
        return
      }
      if (!cursor) {
        await initBaseline()
        return
      }
      inFlight = true
      pending = false
      const since = cursor
      try {
        const result = await fetchBrowserNotifications({ data: { workspaceId, since } })
        if (cancelled) return
        const nextMs = Math.max(Date.parse(since), Date.parse(result.now) - 1)
        cursor = new Date(nextMs).toISOString()
        for (const entry of result.entries) {
          if (isNotificationShown(entry)) continue
          const { title, body } = formatBrowserNotification(entry)
          const shown = await showLocalNotification(
            title,
            {
              body,
              icon: browserNotificationIcon,
              tag: entry.id,
              data: { url: browserNotificationHref(entry, true) },
            },
            () => {
              void openEntry(entry)
            },
          )
          if (shown) markNotificationShown(entry)
        }
      } catch {
        // Keep the cursor and try again on the next event.
      } finally {
        inFlight = false
        if (pending && !cancelled) {
          pending = false
          void poll()
        }
      }
    }

    triggerRef.current = () => {
      void poll()
    }
    void initBaseline()
    const unsubscribe = onBrowserNotificationPreferencesChanged(() => {
      if (!cursor) void initBaseline()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [active, navigate, pushSubscribed, workspaceId])

  const check = useCallback(() => {
    triggerRef.current()
  }, [])
  const syncPush = useCallback(() => {
    syncRef.current()
  }, [])
  return { check, syncPush }
}
// Loads one issue, project or todo next to the current page, with the same actions as the page.
export function ProjectScope({
  projectId,
  issueId,
  work,
  fallback = null,
  children,
}: {
  projectId?: string
  issueId?: string
  work?: boolean
  fallback?: ReactNode
  children: ReactNode
}) {
  const outer = useProject()
  const { shell } = outer
  const workspaceId = outer.account.active.id
  const [view, setView] = useState<ProjectView | null>(null)
  const [failed, setFailed] = useState(false)
  const revision = useRef(0)
  const load = useCallback(async () => {
    const n = ++revision.current
    try {
      const result = await getProject({ data: { workspaceId, projectId, issueId, work } })
      if (n !== revision.current) return
      setView(result)
      setFailed(false)
    } catch {
      if (n === revision.current) setFailed(true)
    }
  }, [workspaceId, projectId, issueId, work])
  // Every live update replaces the data of the surrounding page.
  useEffect(() => {
    const timer = window.setTimeout(load)
    return () => window.clearTimeout(timer)
  }, [load, shell])
  async function reload() {
    await outer.reload()
    await load()
  }
  async function send(command: Command) {
    const id = await outer.send(command)
    await load()
    return id
  }
  return (
    <ProjectContext value={{ ...outer, view, reload, send }}>
      {view ? (
        children
      ) : failed ? (
        <p role="alert" className="p-5 text-destructive">
          Could not load this item.{' '}
          <Button variant="outline" size="sm" onClick={load}>
            Try again
          </Button>
        </p>
      ) : (
        fallback
      )}
    </ProjectContext>
  )
}

const tiles = ['#5b5bd6', '#0f766e', '#b45309', '#be185d', '#1d4ed8', '#4d7c0f']
export function ProjectTile({
  id,
  large,
  className,
}: {
  id: string
  large?: boolean
  className?: string
}) {
  const { shell } = useProject()
  const index = shell?.projects.findIndex((p) => p.id === id) ?? -1
  const project = shell?.projects[index]
  const size = cn(
    large ? 'size-6 rounded-md text-xs' : 'size-[18px] rounded-[5px] text-[10px]',
    className,
  )
  return (
    <IconImage icon={project?.icon} className={size}>
      <span
        aria-hidden
        className={cn(
          'grid shrink-0 place-items-center font-sans font-semibold text-white shadow-block',
          size,
        )}
        style={{ background: tiles[Math.max(index, 0) % tiles.length] }}
      >
        {project?.key[0] ?? '?'}
      </span>
    </IconImage>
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
            await navigate({ to: '/board', search: { project } })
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
  const target = useProjectTarget()
  return (project: string) => navigate(target(project))
}
const layoutKey = 'tsumiki-issue-layout'
const noUpdates = () => () => {}
type Layout = '/board' | '/issues'
let lastLayout: Layout | undefined
// The browser can refuse access to its storage. The layout then lasts until the next reload.
function storedLayout(): Layout {
  try {
    lastLayout ??= localStorage.getItem(layoutKey) === '/issues' ? '/issues' : '/board'
  } catch {}
  return lastLayout ?? '/board'
}
export function useIssueLayout() {
  const stored = useSyncExternalStore<Layout>(noUpdates, storedLayout, () => '/board')
  // The full page of an issue has the address of the list, but says nothing about the layout.
  // Both come from the same location, because the search of the matches changes a moment later.
  const layout = useRouterState({
    select: ({ location: { pathname, search } }) =>
      !search.issue && (pathname === '/board' || pathname === '/issues') ? pathname : undefined,
  })
  useEffect(() => {
    if (!layout) return
    lastLayout = layout
    try {
      localStorage.setItem(layoutKey, layout)
    } catch {}
  }, [layout])
  return layout ?? stored
}
// Another project opens the way you left the last one: its docs, or its issues as board or list.
export function useProjectTarget() {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const { project: current, saved } = useSearch({ from: '__root__' })
  const layout = useIssueLayout()
  return (project: string) => ({
    to: path === '/docs' && project !== current ? ('/docs' as const) : layout,
    // Only the built-in views exist in every project.
    search: {
      project,
      saved: path !== '/docs' && (saved === 'mine' || saved === 'unassigned') ? saved : undefined,
    },
  })
}

export function ProjectStart() {
  const { view, createProject } = useProject()
  if (!view) return <ListSkeleton label="Loading projects…" className="p-3 md:p-6" />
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
