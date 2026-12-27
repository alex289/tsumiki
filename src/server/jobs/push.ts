import { and, eq, lte, sql } from 'drizzle-orm'
import { enabled } from '../../lib/notifications'
import type { Database, Environment } from '../auth/registration'
import { notification, organization, pushDelivery, pushSubscription, user } from '../db/schema'
import { personalId } from '../domain/personal'
import { getVapidKeys, unsealSubscription } from '../domain/push'
import { memberAccess } from '../domain/workspaces'
import { postPush, sendWebPush, type PushTransport } from '../webhooks/web-push'

type Row = typeof pushDelivery.$inferSelect

const due = (workspaceId: string, now: Date) =>
  and(eq(pushDelivery.workspaceId, workspaceId), lte(pushDelivery.dueAt, now))

function prepare(db: Database, row: Row) {
  const sub = db
    .select()
    .from(pushSubscription)
    .where(eq(pushSubscription.id, row.subscriptionId))
    .get()
  if (!sub) return
  if (sub.workspaceId !== personalId(sub.userId)) return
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

async function deliver(
  db: Database,
  env: Environment,
  { workspaceId, id }: Pick<Row, 'workspaceId' | 'id'>,
  now: Date,
  transport: PushTransport,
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
  const vapid = getVapidKeys(db, env)
  const secret = unsealSubscription(env, sub)
  const result = await sendWebPush(
    env,
    secret,
    vapid,
    {
      title: row.title,
      body: row.body,
      url: row.url,
      tag: row.tag ?? undefined,
    },
    { urgency: row.urgency },
    transport,
  )
  if (result === 'gone') {
    db.delete(pushSubscription)
      .where(
        and(eq(pushSubscription.workspaceId, sub.workspaceId), eq(pushSubscription.id, sub.id)),
      )
      .run()
    return false
  }
  if (result === 'sent') {
    db.transaction((tx) => {
      tx.update(pushSubscription)
        .set({ lastSentAt: now })
        .where(
          and(eq(pushSubscription.workspaceId, sub.workspaceId), eq(pushSubscription.id, sub.id)),
        )
        .run()
      tx.delete(pushDelivery).where(match).run()
    })
    return true
  }
  if (row.attempts < 4) {
    db.update(pushDelivery)
      .set({ dueAt: new Date(now.getTime() + 60000 * 2 ** (row.attempts - 1)) })
      .where(match)
      .run()
  } else {
    db.delete(pushDelivery).where(match).run()
  }
  return false
}

export const pushLanes = () => ({ active: new Set<string>(), served: new Map<string, number>() })
const maxLanes = 32
const turn = 10000

export async function flushPushDeliveries(
  db: Database,
  env: Environment,
  now = new Date(),
  transport: PushTransport = postPush,
  { active, served } = pushLanes(),
) {
  const waiting = new Map<string, string[]>()
  for (const { workspaceId } of db
    .select({ workspaceId: organization.id })
    .from(organization)
    .all()) {
    for (const { id } of db
      .selectDistinct({ id: pushDelivery.subscriptionId })
      .from(pushDelivery)
      .where(due(workspaceId, now))
      .all()) {
      if (!active.has(id)) waiting.set(id, [...(waiting.get(id) ?? []), workspaceId])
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
        if (!(await deliver(db, env, row, now, transport)) || Date.now() - started > turn) return
      }
    }
  }

  const next = [...waiting]
    .sort(([a], [b]) => (served.get(a) ?? 0) - (served.get(b) ?? 0))
    .slice(0, Math.max(0, maxLanes - active.size))
  await Promise.all(
    next.map(async ([id, workspaces]) => {
      active.add(id)
      try {
        await serve(id, workspaces)
      } finally {
        active.delete(id)
        served.set(id, Date.now())
      }
    }),
  )
}

// The server route, server functions, and Nitro startup plugin can live in separate chunks.
const runtime = globalThis as typeof globalThis & {
  tsumikiPushKick?: WeakMap<Database, () => void>
}
const kicks = (runtime.tsumikiPushKick ??= new WeakMap<Database, () => void>())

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
