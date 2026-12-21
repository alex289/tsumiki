import type { Database } from '../auth/registration'
import { type Context, requireWorkspace, WorkspaceError } from './workspaces'

type Notify = () => void
// The server route and server functions can live in separate Nitro chunks.
const runtime = globalThis as typeof globalThis & {
  tsumikiStreams?: WeakMap<Database, Map<string, Set<Notify>>>
}
const streams = (runtime.tsumikiStreams ??= new WeakMap<Database, Map<string, Set<Notify>>>())

export function publishChange(db: Database, workspaceId: string) {
  for (const notify of streams.get(db)?.get(workspaceId) ?? []) notify()
}

export async function workspaceStream(
  { db, headers, auth }: Context,
  workspaceId: string,
  signal: AbortSignal,
) {
  async function check() {
    const session = await auth.api.getSession({ headers })
    if (!session) throw new WorkspaceError('Sign in to continue.')
    requireWorkspace(db, session, workspaceId)
  }
  try {
    await check()
  } catch {
    return new Response(null, { status: 403 })
  }
  const rooms = streams.get(db) ?? new Map<string, Set<Notify>>()
  streams.set(db, rooms)
  const listeners = rooms.get(workspaceId) ?? new Set<Notify>()
  rooms.set(workspaceId, listeners)
  const encoder = new TextEncoder()
  let stop: (cancelled?: boolean) => void
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      async function write(message: string) {
        try {
          await check()
          if (!closed) controller.enqueue(encoder.encode(message))
        } catch {
          stop()
        }
      }
      const notify = () => {
        void write('data: changed\n\n')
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
        listeners.delete(notify)
        if (!listeners.size) rooms.delete(workspaceId)
        if (!cancelled) controller.close()
      }
      listeners.add(notify)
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
