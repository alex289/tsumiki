import { createHash, randomUUID } from 'node:crypto'
import { and, count, eq } from 'drizzle-orm'
import type { PushCommand } from '../../lib/notifications'
import type { Database, Environment } from '../auth/registration'
import { pushSubscription, vapidKey } from '../db/schema'
import { seal, unseal } from '../secrets'
import { resolveWebhook } from '../webhooks/transport'
import {
  generateVapidKeys,
  postPush,
  sendWebPush,
  type PushSubscriptionSecret,
  type PushTransport,
  type VapidKeys,
} from '../webhooks/web-push'
import { personalId } from './personal'
import { access, memberAccess, WorkspaceError, type Context } from './workspaces'

const vapidBinding = {
  id: 'vapid',
  workspaceId: 'instance',
  channel: 'push' as const,
  purpose: 'vapid' as const,
}

export function hashEndpoint(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex')
}

export function getVapidKeys(db: Database, env: Environment): VapidKeys {
  const existing = db.select().from(vapidKey).where(eq(vapidKey.id, 1)).get()
  if (existing) {
    return {
      publicKey: existing.publicKey,
      privateKey: unseal(env, { ...vapidBinding, secret: existing.privateKey }),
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

export async function managePush(
  ctx: Context,
  input: PushCommand,
  transport: PushTransport = postPush,
): Promise<{ publicKey: string; count: number }> {
  const { db, env } = ctx
  const { actor, workspaceId } = await access(ctx, input.workspaceId)
  const personal = personalId(actor)
  memberAccess(db, actor, personal)

  const keys = getVapidKeys(db, env)

  if (input.action === 'status') {
    return { publicKey: keys.publicKey, count: subscriptionCount(db, personal, actor) }
  }

  if (input.action === 'subscribe') {
    const { endpoint, p256dh, auth } = input.subscription
    const rawPublic = Buffer.from(p256dh, 'base64url')
    const rawAuth = Buffer.from(auth, 'base64url')
    if (rawPublic.length !== 65 || rawPublic[0] !== 0x04 || rawAuth.length !== 16)
      throw new WorkspaceError('Invalid push subscription keys.')
    try {
      await resolveWebhook(new URL(endpoint), env.TSUMIKI_WEBHOOK_HOSTS)
    } catch {
      throw new WorkspaceError('Push endpoint is not allowed.')
    }
    // DNS resolution is asynchronous. Re-verify membership before writing.
    const current = await access(ctx, workspaceId)
    if (current.actor !== actor) throw new WorkspaceError('Permission denied.')
    memberAccess(db, actor, personal)

    const endpointHash = hashEndpoint(endpoint)
    const match = and(
      eq(pushSubscription.workspaceId, personal),
      eq(pushSubscription.userId, actor),
      eq(pushSubscription.endpointHash, endpointHash),
    )
    const existing = db
      .select({ id: pushSubscription.id })
      .from(pushSubscription)
      .where(match)
      .get()
    const id = existing?.id ?? randomUUID()
    const secret = seal(
      env,
      { id, workspaceId: personal, channel: 'push' },
      JSON.stringify({ endpoint, p256dh, auth } satisfies PushSubscriptionSecret),
    )
    if (existing) {
      db.update(pushSubscription).set({ secret }).where(match).run()
    } else {
      db.insert(pushSubscription)
        .values({
          id,
          workspaceId: personal,
          userId: actor,
          endpointHash,
          secret,
          createdAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            pushSubscription.workspaceId,
            pushSubscription.userId,
            pushSubscription.endpointHash,
          ],
          set: { secret },
        })
        .run()
    }
    return { publicKey: keys.publicKey, count: subscriptionCount(db, personal, actor) }
  }

  const endpointHash = hashEndpoint(input.endpoint)
  const match = and(
    eq(pushSubscription.workspaceId, personal),
    eq(pushSubscription.userId, actor),
    eq(pushSubscription.endpointHash, endpointHash),
  )

  if (input.action === 'unsubscribe') {
    db.delete(pushSubscription).where(match).run()
    return { publicKey: keys.publicKey, count: subscriptionCount(db, personal, actor) }
  }

  const row = db.select().from(pushSubscription).where(match).get()
  if (!row) throw new WorkspaceError('Push notifications are not enabled on this device.')
  const subscription = unsealSubscription(env, row)
  const result = await sendWebPush(
    env,
    subscription,
    keys,
    {
      title: 'Tsumiki',
      body: 'Push notifications are working on this device.',
      url: '/settings#notifications',
      tag: 'tsumiki-test',
    },
    { urgency: 'high', ttl: 300 },
    transport,
  )
  if (result === 'gone') {
    db.delete(pushSubscription).where(match).run()
    throw new WorkspaceError('This push subscription expired. Enable push notifications again.')
  }
  if (result === 'failed') {
    throw new WorkspaceError('Could not deliver the test push notification.')
  }
  db.update(pushSubscription).set({ lastSentAt: new Date() }).where(match).run()
  return { publicKey: keys.publicKey, count: subscriptionCount(db, personal, actor) }
}
