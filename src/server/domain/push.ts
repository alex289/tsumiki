import { createHash, randomUUID } from 'node:crypto'
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm'
import type { PushCommand } from '../../lib/notifications'
import type { Database, Environment } from '../auth/registration'
import { pushSubscription, session, vapidKey } from '../db/schema'
import { seal, unseal } from '../secrets'
import { resolveWebhook } from '../webhooks/transport'
import {
  PushKeyError,
  generateVapidKeys,
  postPush,
  sendWebPush,
  validatePushKeys,
  type PushSubscriptionSecret,
  type PushTransport,
  type VapidKeys,
} from '../webhooks/web-push'
import { personalId } from './personal'
import { access, currentSession, memberAccess, WorkspaceError, type Context } from './workspaces'

export const maxSubscriptionsPerUser = 15
const testWindowMs = 60_000
const maxTestPerWindow = 5

const vapidBinding = {
  id: 'vapid',
  workspaceId: 'instance',
  channel: 'push' as const,
  purpose: 'vapid' as const,
}

const testHits = new Map<string, number[]>()

export function pushAllowedHosts(): readonly string[] {
  // Web Push endpoints must always be public HTTPS in production; never inherit TSUMIKI_WEBHOOK_HOSTS.
  return process.env.TSUMIKI_E2E === '1' ? ['127.0.0.1'] : []
}

export function resetTestPushRateLimit() {
  testHits.clear()
}

function checkTestRateLimit(userId: string, now = Date.now()) {
  const cutoff = now - testWindowMs
  const recent = (testHits.get(userId) ?? []).filter((ts) => ts > cutoff)
  if (recent.length >= maxTestPerWindow)
    throw new WorkspaceError('Too many test notifications. Please wait a minute and try again.')
  recent.push(now)
  testHits.set(userId, recent)
  if (testHits.size > 1000) {
    for (const [id, hits] of testHits) {
      if (!hits.some((ts) => ts > cutoff)) testHits.delete(id)
    }
  }
}

export function hashEndpoint(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex')
}

export function getVapidKeys(db: Database, env: Environment): VapidKeys {
  const existing = db.select().from(vapidKey).where(eq(vapidKey.id, 1)).get()
  if (existing) {
    try {
      return {
        publicKey: existing.publicKey,
        privateKey: unseal(env, { ...vapidBinding, secret: existing.privateKey }),
      }
    } catch {
      console.warn(
        'Stored VAPID private key could not be decrypted; regenerating VAPID keys and clearing push subscriptions.',
      )
      const regenerated = generateVapidKeys()
      const sealed = seal(env, vapidBinding, regenerated.privateKey)
      db.transaction((tx) => {
        tx.update(vapidKey)
          .set({ publicKey: regenerated.publicKey, privateKey: sealed, createdAt: new Date() })
          .where(eq(vapidKey.id, 1))
          .run()
        tx.delete(pushSubscription).run()
      })
      return regenerated
    }
  }
  const generated = generateVapidKeys()
  db.insert(vapidKey)
    .values({
      id: 1,
      publicKey: generated.publicKey,
      privateKey: seal(env, vapidBinding, generated.privateKey),
      createdAt: new Date(),
    })
    .onConflictDoNothing()
    .run()
  const stored = db.select().from(vapidKey).where(eq(vapidKey.id, 1)).get()!
  return {
    publicKey: stored.publicKey,
    privateKey: unseal(env, { ...vapidBinding, secret: stored.privateKey }),
  }
}

function pruneExpiredSubscriptions(
  db: Database,
  personal: string,
  actor: string,
  now = new Date(),
) {
  const rows = db
    .select({
      id: pushSubscription.id,
      sessionId: pushSubscription.sessionId,
      expiresAt: session.expiresAt,
    })
    .from(pushSubscription)
    .leftJoin(session, eq(session.id, pushSubscription.sessionId))
    .where(and(eq(pushSubscription.workspaceId, personal), eq(pushSubscription.userId, actor)))
    .all()
  const expired = rows
    .filter((row) => row.sessionId !== null && (!row.expiresAt || row.expiresAt <= now))
    .map((row) => row.id)
  if (expired.length) {
    db.delete(pushSubscription)
      .where(
        and(
          eq(pushSubscription.workspaceId, personal),
          eq(pushSubscription.userId, actor),
          inArray(pushSubscription.id, expired),
        ),
      )
      .run()
  }
}

function subscriptionCount(db: Database, personal: string, actor: string): number {
  return db
    .select({ value: count() })
    .from(pushSubscription)
    .where(and(eq(pushSubscription.workspaceId, personal), eq(pushSubscription.userId, actor)))
    .get()!.value
}

export function unsealSubscription(
  env: Environment,
  row: Pick<typeof pushSubscription.$inferSelect, 'id' | 'workspaceId' | 'secret'>,
): PushSubscriptionSecret {
  return JSON.parse(
    unseal(env, { id: row.id, workspaceId: row.workspaceId, channel: 'push', secret: row.secret }),
  ) as PushSubscriptionSecret
}

export type PushStatusResult = {
  publicKey: string
  count: number
  registered: boolean
  lastError: string | null
}

function statusFor(
  db: Database,
  personal: string,
  actor: string,
  publicKey: string,
  endpoint?: string,
): PushStatusResult {
  const total = subscriptionCount(db, personal, actor)
  if (!endpoint) return { publicKey, count: total, registered: false, lastError: null }
  const row = db
    .select({ lastError: pushSubscription.lastError })
    .from(pushSubscription)
    .where(
      and(
        eq(pushSubscription.workspaceId, personal),
        eq(pushSubscription.userId, actor),
        eq(pushSubscription.endpointHash, hashEndpoint(endpoint)),
      ),
    )
    .get()
  return {
    publicKey,
    count: total,
    registered: !!row,
    lastError: row?.lastError ?? null,
  }
}

export async function managePush(
  ctx: Context,
  input: PushCommand,
  transport: PushTransport = postPush,
  allowedHosts: readonly string[] = pushAllowedHosts(),
): Promise<PushStatusResult> {
  const { db, env } = ctx
  const { actor, workspaceId } = await access(ctx, input.workspaceId)
  const personal = personalId(actor)
  memberAccess(db, actor, personal)
  pruneExpiredSubscriptions(db, personal, actor)

  const keys = getVapidKeys(db, env)

  if (input.action === 'status') {
    return statusFor(db, personal, actor, keys.publicKey, input.endpoint)
  }

  if (input.action === 'subscribe') {
    const { endpoint, p256dh, auth } = input.subscription
    try {
      validatePushKeys(p256dh, auth)
    } catch (error) {
      if (error instanceof PushKeyError) throw new WorkspaceError('Invalid push subscription keys.')
      throw error
    }
    try {
      await resolveWebhook(new URL(endpoint), allowedHosts)
    } catch {
      throw new WorkspaceError('Push endpoint is not allowed.')
    }
    // DNS resolution is asynchronous. Re-verify session and membership before writing.
    const current = await access(ctx, workspaceId)
    if (current.actor !== actor) throw new WorkspaceError('Permission denied.')
    memberAccess(db, actor, personal)
    const activeSession = await currentSession(ctx.auth, ctx.headers)
    if (!activeSession || activeSession.user.id !== actor)
      throw new WorkspaceError('Sign in to continue.')

    const endpointHash = hashEndpoint(endpoint)
    const id = randomUUID()
    const secret = seal(
      env,
      { id, workspaceId: personal, channel: 'push' },
      JSON.stringify({ endpoint, p256dh, auth } satisfies PushSubscriptionSecret),
    )
    const now = new Date()
    db.transaction((tx) => {
      // One browser endpoint can only ever belong to a single account.
      tx.delete(pushSubscription).where(eq(pushSubscription.endpointHash, endpointHash)).run()
      const existing = tx
        .select({ id: pushSubscription.id })
        .from(pushSubscription)
        .where(and(eq(pushSubscription.workspaceId, personal), eq(pushSubscription.userId, actor)))
        .orderBy(
          asc(sql`coalesce(${pushSubscription.lastSentAt}, ${pushSubscription.createdAt})`),
          asc(pushSubscription.createdAt),
        )
        .all()
      const excess = existing.length - (maxSubscriptionsPerUser - 1)
      if (excess > 0) {
        tx.delete(pushSubscription)
          .where(
            and(
              eq(pushSubscription.workspaceId, personal),
              eq(pushSubscription.userId, actor),
              inArray(
                pushSubscription.id,
                existing.slice(0, excess).map((row) => row.id),
              ),
            ),
          )
          .run()
      }
      tx.insert(pushSubscription)
        .values({
          id,
          workspaceId: personal,
          userId: actor,
          sessionId: activeSession.session.id,
          endpointHash,
          secret,
          createdAt: now,
          lastError: null,
        })
        .run()
    })
    return statusFor(db, personal, actor, keys.publicKey, endpoint)
  }

  const endpointHash = hashEndpoint(input.endpoint)
  const match = and(
    eq(pushSubscription.workspaceId, personal),
    eq(pushSubscription.userId, actor),
    eq(pushSubscription.endpointHash, endpointHash),
  )

  if (input.action === 'unsubscribe') {
    db.delete(pushSubscription).where(match).run()
    return statusFor(db, personal, actor, keys.publicKey)
  }

  checkTestRateLimit(actor)
  const row = db.select().from(pushSubscription).where(match).get()
  if (!row) throw new WorkspaceError('Push notifications are not enabled on this device.')
  let subscription: PushSubscriptionSecret
  try {
    subscription = unsealSubscription(env, row)
  } catch {
    db.delete(pushSubscription).where(match).run()
    throw new WorkspaceError('This push subscription is no longer valid. Enable it again.')
  }
  const result = await sendWebPush(
    env,
    subscription,
    keys,
    {
      title: 'Tsumiki',
      body: 'Push notifications are working on this device.',
      url: '/settings#notifications',
      tag: 'tsumiki-test',
      renotify: true,
    },
    { urgency: 'high', ttl: 300, allowedHosts },
    transport,
  )
  if (result.status === 'gone') {
    db.delete(pushSubscription).where(match).run()
    throw new WorkspaceError('This push subscription expired. Enable push notifications again.')
  }
  if (result.status === 'permanent') {
    db.update(pushSubscription).set({ lastError: result.reason }).where(match).run()
    throw new WorkspaceError('Could not deliver the test push notification.')
  }
  if (result.status === 'transient') {
    throw new WorkspaceError('Could not deliver the test push notification.')
  }
  db.update(pushSubscription).set({ lastSentAt: new Date(), lastError: null }).where(match).run()
  return statusFor(db, personal, actor, keys.publicKey, input.endpoint)
}
