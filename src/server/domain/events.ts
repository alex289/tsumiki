import type { Database } from '../auth/registration'
import { wakePushWorker } from '../jobs/push'
import {
  accessibleIds,
  type Context,
  currentSession,
  requireWorkspace,
  WorkspaceError,
} from './workspaces'

type Notify = (event?: string) => void
// The server route and server functions can live in separate Nitro chunks.
const runtime = globalThis as typeof globalThis & {
  tsumikiStreams?: WeakMap<Database, Map<string, Set<Notify>>>
}
const streams = (runtime.tsumikiStreams ??= new WeakMap<Database, Map<string, Set<Notify>>>())

export function publishChange(db: Database, workspaceId: string) {
  wakePushWorker(db)
  for (const notify of streams.get(db)?.get(workspaceId) ?? []) notify('changed')
}

export function publishPushChange(db: Database, personalWorkspaceId: string) {
  for (const notify of streams.get(db)?.get(personalWorkspaceId) ?? []) notify('push-changed')
}

export async function workspaceStream(
  { db, headers, auth }: Context,
  workspaceId: string,
  signal: AbortSignal,
) {
  async function check() {
    const session = await currentSession(auth, headers)
    if (!session) throw new WorkspaceError('Sign in to continue.')
    requireWorkspace(db, session, workspaceId)
    return accessibleIds(db, session.user.id)
  }
  let ids: string[]
  try {
    ids = await check()
  } catch {
    return new Response(null, { status: 403 })
  }
  const rooms = streams.get(db) ?? new Map<string, Set<Notify>>()
  streams.set(db, rooms)
  const subscriptions = ids.map((id) => {
    const listeners = rooms.get(id) ?? new Set<Notify>()
    rooms.set(id, listeners)
    return { id, listeners }
  })
  const encoder = new TextEncoder()
  let stop: (cancelled?: boolean) => void
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      async function write(message: string) {
        try {
          const current = await check()
          if (current.length !== ids.length || ids.some((id) => !current.includes(id)))
            return stop()
          if (!closed) controller.enqueue(encoder.encode(message))
        } catch {
          stop()
        }
      }
      const notify: Notify = (event = 'changed') => {
        void write(`data: ${event}\n\n`)
      }
      const timer = setInterval(() => {
        void write(': keep-alive\n\n')
      }, 15000)
      const abort = () => stop()
      stop = (cancelled = false) => {
        if (closed) return
        closed = true
        clearInterval(timer)
        signal.removeEventListener('abort', abort)
        for (const { id, listeners } of subscriptions) {
          listeners.delete(notify)
          if (!listeners.size) rooms.delete(id)
        }
        if (!cancelled) controller.close()
      }
      for (const { listeners } of subscriptions) listeners.add(notify)
      signal.addEventListener('abort', abort, { once: true })
      controller.enqueue(encoder.encode('retry: 2000\n\ndata: ready\n\n'))
      if (signal.aborted) stop()
    },
    cancel() {
      stop(true)
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
