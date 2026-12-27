import { and, eq, lte, sql } from 'drizzle-orm'
import { enabled } from '../../lib/notifications'
import type { Database, Environment } from '../auth/registration'
import { notification, organization, pushDelivery, pushSubscription, user } from '../db/schema'
import { publishPushChange } from '../domain/events'
import { getVapidKeys, pushAllowedHosts, unsealSubscription } from '../domain/push'
import { memberAccess } from '../domain/workspaces'
import {
  postPush,
  sendWebPush,
  type PushSubscriptionSecret,
  type PushTransport,
} from '../webhooks/web-push'

type Row = typeof pushDelivery.$inferSelect

const due = (workspaceId: string, now: Date) =>
  and(eq(pushDelivery.workspaceId, workspaceId), lte(pushDelivery.dueAt, now))

function prepare(db: Database, row: Row) {
  const sub = db
    .select()
    .from(pushSubscription)
    .where(
      and(
        eq(pushSubscription.id, row.subscriptionId),
        eq(pushSubscription.workspaceId, sql<string>`'personal-' || ${pushSubscription.userId}`),
      ),
    )
    .get()
  if (!sub) return
  try {
    memberAccess(db, sub.userId, row.workspaceId)
    memberAccess(db, sub.userId, sub.workspaceId)
  } catch {
    return
  }
  const settings =
    db.select({ value: user.notificationSettings }).from(user).where(eq(user.id, sub.userId)).get()
      ?.value ?? null
  if (!enabled(settings, 'browser', row.kind)) return
  if (row.notificationId) {
    const notice = db
      .select({ readAt: notification.readAt })
      .from(notification)
      .where(
        and(
          eq(notification.workspaceId, row.workspaceId),
          eq(notification.userId, sub.userId),
          eq(notification.id, row.notificationId),
        ),
      )
      .get()
    if (notice?.readAt) return
  }
  return sub
}

function scheduleRetryOrDrop(
  db: Database,
  row: Pick<Row, 'workspaceId' | 'id' | 'attempts'>,
  now: Date,
  retryAfterMs?: number,
) {
  const match = and(eq(pushDelivery.workspaceId, row.workspaceId), eq(pushDelivery.id, row.id))
  if (row.attempts < 4) {
    const backoff = 60000 * 2 ** (row.attempts - 1)
    const delay = retryAfterMs ? Math.max(backoff, retryAfterMs) : backoff
    db.update(pushDelivery)
      .set({ dueAt: new Date(now.getTime() + delay) })
      .where(match)
      .run()
  } else {
    db.delete(pushDelivery).where(match).run()
  }
}

async function deliver(
  db: Database,
  env: Environment,
  { workspaceId, id }: Pick<Row, 'workspaceId' | 'id'>,
  now: Date,
  transport: PushTransport,
  allowedHosts: readonly string[],
  backoffUntil: Map<string, number>,
) {
  const match = and(eq(pushDelivery.workspaceId, workspaceId), eq(pushDelivery.id, id))
  // Claim before performing I/O. A restart releases the lease after one minute.
  const row = db
    .update(pushDelivery)
    .set({ attempts: sql`${pushDelivery.attempts}+1`, dueAt: new Date(now.getTime() + 60000) })
    .where(and(due(workspaceId, now), match))
    .returning()
    .get()
  if (!row) return true
  const sub = prepare(db, row)
  if (!sub) {
    db.delete(pushDelivery).where(match).run()
    return true
  }
  const subMatch = and(
    eq(pushSubscription.workspaceId, sub.workspaceId),
    eq(pushSubscription.id, sub.id),
  )
  let secret: PushSubscriptionSecret
  try {
    secret = unsealSubscription(env, sub)
  } catch {
    // Corrupted or undecryptable subscription secret cannot ever succeed; remove it.
    db.delete(pushSubscription).where(subMatch).run()
    return false
  }
  try {
    const vapid = getVapidKeys(db, env)
    inFlightPushIds.add(row.id)
    let result: Awaited<ReturnType<typeof sendWebPush>>
    try {
      result = await sendWebPush(
        env,
        secret,
        vapid,
        {
          title: row.title,
          body: row.body,
          url: row.url,
          tag: row.tag ?? undefined,
          renotify: row.renotify || undefined,
        },
        { urgency: row.urgency, allowedHosts },
        transport,
      )
    } finally {
      inFlightPushIds.delete(row.id)
    }
    if (result.status === 'gone' || result.status === 'invalid_subscription') {
      db.delete(pushSubscription).where(subMatch).run()
      publishPushChange(db, sub.workspaceId)
      return false
    }
    if (result.status === 'permanent') {
      db.transaction((tx) => {
        // Never delete a healthy subscription on a payload-only failure; record HTTP rejections as lastError.
        if (result.code)
          tx.update(pushSubscription).set({ lastError: result.reason }).where(subMatch).run()
        tx.delete(pushDelivery).where(match).run()
      })
      if (result.code) publishPushChange(db, sub.workspaceId)
      return false
    }
    if (result.status === 'sent') {
      backoffUntil.delete(sub.id)
      db.transaction((tx) => {
        tx.update(pushSubscription).set({ lastSentAt: now, lastError: null }).where(subMatch).run()
        tx.delete(pushDelivery).where(match).run()
      })
      return true
    }
    if (result.retryAfterMs) {
      const until = now.getTime() + result.retryAfterMs
      backoffUntil.set(sub.id, Math.max(backoffUntil.get(sub.id) ?? 0, until))
    }
    scheduleRetryOrDrop(db, row, now, result.retryAfterMs)
    return false
  } catch {
    scheduleRetryOrDrop(db, row, now)
    return false
  }
}

export const pushLanes = () => ({
  active: new Set<string>(),
  activeUsers: new Map<string, number>(),
  served: new Map<string, number>(),
  backoffUntil: new Map<string, number>(),
})
const maxLanes = 32
const maxLanesPerUser = 3
const maxTrackedEntries = 1000
const turn = 10000

export async function flushPushDeliveries(
  db: Database,
  env: Environment,
  now = new Date(),
  transport: PushTransport = postPush,
  state = pushLanes(),
  allowedHosts: readonly string[] = pushAllowedHosts(),
) {
  const { active, activeUsers, served, backoffUntil } = state
  const nowMs = now.getTime()
  const waiting = new Map<string, { userId: string; workspaces: string[] }>()
  for (const { workspaceId } of db
    .select({ workspaceId: organization.id })
    .from(organization)
    .all()) {
    for (const { id, userId } of db
      .selectDistinct({ id: pushDelivery.subscriptionId, userId: pushSubscription.userId })
      .from(pushDelivery)
      .innerJoin(
        pushSubscription,
        and(
          eq(pushSubscription.id, pushDelivery.subscriptionId),
          eq(pushSubscription.workspaceId, sql<string>`'personal-' || ${pushSubscription.userId}`),
        ),
      )
      .where(due(workspaceId, now))
      .all()) {
      if (active.has(id)) continue
      const until = backoffUntil.get(id)
      if (until && until > nowMs) continue
      if (until) backoffUntil.delete(id)
      const entry = waiting.get(id)
      if (entry) entry.workspaces.push(workspaceId)
      else waiting.set(id, { userId, workspaces: [workspaceId] })
    }
  }

  async function serve(subscriptionId: string, workspaces: string[]) {
    const started = Date.now()
    for (const workspaceId of workspaces) {
      const rows = db
        .select({ workspaceId: pushDelivery.workspaceId, id: pushDelivery.id })
        .from(pushDelivery)
        .where(and(due(workspaceId, now), eq(pushDelivery.subscriptionId, subscriptionId)))
        .orderBy(pushDelivery.dueAt)
        .limit(50)
        .all()
      for (const row of rows) {
        if (
          !(await deliver(db, env, row, now, transport, allowedHosts, backoffUntil)) ||
          Date.now() - started > turn
        )
          return
      }
    }
  }

  const ordered = [...waiting].sort(([a], [b]) => (served.get(a) ?? 0) - (served.get(b) ?? 0))
  const chosen: Array<[string, { userId: string; workspaces: string[] }]> = []
  const plannedUsers = new Map<string, number>()
  for (const item of ordered) {
    if (active.size + chosen.length >= maxLanes) break
    const userId = item[1].userId
    const used = (activeUsers.get(userId) ?? 0) + (plannedUsers.get(userId) ?? 0)
    if (used >= maxLanesPerUser) continue
    plannedUsers.set(userId, (plannedUsers.get(userId) ?? 0) + 1)
    chosen.push(item)
  }

  await Promise.all(
    chosen.map(async ([id, { userId, workspaces }]) => {
      active.add(id)
      activeUsers.set(userId, (activeUsers.get(userId) ?? 0) + 1)
      try {
        await serve(id, workspaces)
      } finally {
        active.delete(id)
        const remaining = (activeUsers.get(userId) ?? 1) - 1
        if (remaining <= 0) activeUsers.delete(userId)
        else activeUsers.set(userId, remaining)
        served.set(id, Date.now())
        if (served.size > maxTrackedEntries) {
          const oldest = [...served.entries()].sort((a, b) => a[1] - b[1])
          for (const [staleId] of oldest.slice(0, served.size - maxTrackedEntries))
            served.delete(staleId)
        }
        if (backoffUntil.size > maxTrackedEntries) {
          const oldest = [...backoffUntil.entries()].sort((a, b) => a[1] - b[1])
          for (const [staleId] of oldest.slice(0, backoffUntil.size - maxTrackedEntries))
            backoffUntil.delete(staleId)
        }
      }
    }),
  )
}

// The server route, server functions, and Nitro startup plugin can live in separate chunks.
const runtime = globalThis as typeof globalThis & {
  tsumikiPushKick?: WeakMap<Database, () => void>
  tsumikiPushInFlight?: Set<string>
}
const kicks = (runtime.tsumikiPushKick ??= new WeakMap<Database, () => void>())
const inFlightPushIds = (runtime.tsumikiPushInFlight ??= new Set<string>())

export function isPushInFlight(deliveryId: string): boolean {
  return inFlightPushIds.has(deliveryId)
}

export function wakePushWorker(db: Database) {
  kicks.get(db)?.()
}

export function startPushWorker(db: Database, env: Environment) {
  const state = pushLanes()
  async function tick() {
    try {
      await flushPushDeliveries(db, env, new Date(), postPush, state)
    } catch {
      console.error('Push delivery queue unavailable. Retrying shortly.')
    }
  }
  let soon: ReturnType<typeof setTimeout> | undefined
  const kick = () => {
    if (soon) return
    soon = setTimeout(() => {
      soon = undefined
      void tick()
    }, 50)
    soon.unref()
  }
  kicks.set(db, kick)
  void tick()
  const timer = setInterval(tick, 5000)
  timer.unref()
  return () => {
    if (soon) clearTimeout(soon)
    clearInterval(timer)
    if (kicks.get(db) === kick) kicks.delete(db)
  }
}
