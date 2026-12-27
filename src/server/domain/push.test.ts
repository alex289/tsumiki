import { createDecipheriv, createECDH, hkdfSync } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { beforeEach, expect, test } from 'vitest'
import { inviteSchema } from '../../lib/workspace'
import { cookies, testInstance } from '../auth/test-support'
import { pushDelivery, pushSubscription, session, vapidKey } from '../db/schema'
import { readEnv } from '../env'
import { flushPushDeliveries, pushLanes } from '../jobs/push'
import { deliverDue } from '../jobs/reminders'
import { workspaceStream } from './events'
import { inboxAction } from './inbox'
import { notificationPreferences } from './preferences'
import { projectAction, projectView } from './projects'
import { getVapidKeys, managePush, maxSubscriptionsPerUser, resetTestPushRateLimit } from './push'
import { accountView, workspaceAction, WorkspaceError } from './workspaces'

const localHosts = ['127.0.0.1']

function makeClientKeys() {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const auth = Buffer.alloc(16, 5)
  return {
    privateKey: ecdh.getPrivateKey(),
    publicKey: ecdh.getPublicKey(),
    auth,
    p256dh: ecdh.getPublicKey().toString('base64url'),
    authB64: auth.toString('base64url'),
  }
}

function decryptPayload(
  encrypted: Buffer,
  client: ReturnType<typeof makeClientKeys>,
): { title: string; body: string; url: string; tag?: string; renotify?: boolean } {
  const salt = encrypted.subarray(0, 16)
  const idlen = encrypted.readUInt8(20)
  const asPublic = encrypted.subarray(21, 21 + idlen)
  const body = encrypted.subarray(21 + idlen)
  const ciphertext = body.subarray(0, body.length - 16)
  const authTag = body.subarray(body.length - 16)

  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(client.privateKey)
  const shared = ecdh.computeSecret(asPublic)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), client.publicKey, asPublic])
  const ikm = Buffer.from(hkdfSync('sha256', shared, client.auth, keyInfo, 32))
  const cek = Buffer.from(
    hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
  )
  const nonce = Buffer.from(
    hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12),
  )
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce)
  decipher.setAuthTag(authTag)
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return JSON.parse(plain.subarray(0, plain.length - 1).toString('utf8'))
}

async function setupShared() {
  const instance = testInstance({
    TSUMIKI_REGISTRATION: 'open',
    TSUMIKI_WEBHOOK_HOSTS: '127.0.0.1',
  })
  const owner = { ...instance, headers: cookies(await instance.signup('owner@example.org')) }
  const guest = { ...instance, headers: cookies(await instance.signup('guest@example.org')) }
  const outsider = { ...instance, headers: cookies(await instance.signup('outsider@example.org')) }
  const ownerAccount = (await accountView(owner)).account!
  const guestAccount = (await accountView(guest)).account!
  const outsiderAccount = (await accountView(outsider)).account!
  await workspaceAction(owner, { action: 'create', name: 'Shared' })
  const sharedWorkspaceId = (await accountView(owner)).account!.active.id
  const { link } = await workspaceAction(owner, {
    action: 'invite',
    workspaceId: sharedWorkspaceId,
    email: 'guest@example.org',
    role: 'member',
  })
  await workspaceAction(guest, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  const projectId = await projectAction(owner, sharedWorkspaceId, {
    action: 'project',
    name: 'Website',
    key: 'WEB',
    effortMode: 'points',
  })
  const statuses = (await projectView(owner, { workspaceId: sharedWorkspaceId, projectId }))
    .statuses
  return {
    instance,
    owner,
    guest,
    outsider,
    ownerId: ownerAccount.id,
    guestId: guestAccount.id,
    guestPersonalId: guestAccount.active.id,
    outsiderWorkspaceId: outsiderAccount.active.id,
    sharedWorkspaceId,
    projectId,
    todoStatusId: statuses[1].id,
  }
}

beforeEach(() => {
  resetTestPushRateLimit()
})

test('managePush enforces workspace isolation, rejects webhook-only hosts and validates curve keys', async () => {
  const { instance, guest, outsider, guestPersonalId, outsiderWorkspaceId, sharedWorkspaceId } =
    await setupShared()
  const keys = makeClientKeys()
  const endpoint = 'http://127.0.0.1:49152/push/guest-1'

  // Outsider cannot use a workspace they do not belong to.
  await expect(
    managePush(
      outsider,
      { action: 'status', workspaceId: sharedWorkspaceId },
      undefined,
      localHosts,
    ),
  ).rejects.toThrow(WorkspaceError)
  await expect(
    managePush(outsider, { action: 'status', workspaceId: guestPersonalId }, undefined, localHosts),
  ).rejects.toThrow(WorkspaceError)

  // M1: TSUMIKI_WEBHOOK_HOSTS=127.0.0.1 must NOT allow push subscriptions when allowedHosts is default [].
  await expect(
    managePush(
      guest,
      {
        action: 'subscribe',
        workspaceId: sharedWorkspaceId,
        subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
      },
      undefined,
      [],
    ),
  ).rejects.toThrow(WorkspaceError)

  // H2: Off-curve 65-byte P-256 key is rejected at subscribe time.
  const offCurve = Buffer.alloc(65, 0)
  offCurve[0] = 0x04
  await expect(
    managePush(
      guest,
      {
        action: 'subscribe',
        workspaceId: sharedWorkspaceId,
        subscription: { endpoint, p256dh: offCurve.toString('base64url'), auth: keys.authB64 },
      },
      undefined,
      localHosts,
    ),
  ).rejects.toThrow(WorkspaceError)

  // Subscribing stores encrypted secrets, marks browser configured and reports registered for this endpoint.
  const subscribed = await managePush(
    guest,
    {
      action: 'subscribe',
      workspaceId: sharedWorkspaceId,
      subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
    },
    undefined,
    localHosts,
  )
  expect(subscribed).toMatchObject({ count: 1, registered: true, lastError: null })
  expect(getVapidKeys(instance.db, instance.env).publicKey).toBe(subscribed.publicKey)

  // M4: status accurately distinguishes this device's endpoint from an unregistered endpoint.
  const sameDevice = await managePush(
    guest,
    { action: 'status', workspaceId: sharedWorkspaceId, endpoint },
    undefined,
    localHosts,
  )
  expect(sameDevice.registered).toBe(true)
  const otherDevice = await managePush(
    guest,
    {
      action: 'status',
      workspaceId: sharedWorkspaceId,
      endpoint: 'http://127.0.0.1:49152/push/other',
    },
    undefined,
    localHosts,
  )
  expect(otherDevice).toMatchObject({ count: 1, registered: false })

  const storedVapid = instance.db.select().from(vapidKey).where(eq(vapidKey.id, 1)).get()!
  expect(storedVapid.privateKey).not.toContain('BEGIN PRIVATE KEY')

  const storedSub = instance.db.select().from(pushSubscription).all()
  expect(storedSub).toHaveLength(1)
  expect(storedSub[0].secret).not.toContain(endpoint)
  expect(storedSub[0].secret).not.toContain(keys.p256dh)

  const prefs = await notificationPreferences(guest, sharedWorkspaceId)
  expect(prefs.configured).toContain('browser')

  // Outsider cannot unsubscribe or test guest's subscription even if they guess the endpoint.
  await managePush(
    outsider,
    { action: 'unsubscribe', workspaceId: outsiderWorkspaceId, endpoint },
    undefined,
    localHosts,
  )
  expect(
    (
      await managePush(
        guest,
        { action: 'status', workspaceId: sharedWorkspaceId },
        undefined,
        localHosts,
      )
    ).count,
  ).toBe(1)
  await expect(
    managePush(
      outsider,
      { action: 'test', workspaceId: outsiderWorkspaceId, endpoint },
      undefined,
      localHosts,
    ),
  ).rejects.toThrow(WorkspaceError)

  // Test push succeeds and is rate-limited after 5 calls in one minute (M2).
  const sent: Buffer[] = []
  for (let i = 0; i < 5; i++) {
    await managePush(
      guest,
      { action: 'test', workspaceId: sharedWorkspaceId, endpoint },
      async (_url, headers, body) => {
        expect(headers['content-encoding']).toBe('aes128gcm')
        expect(headers.authorization).toMatch(/^vapid t=.+, k=/)
        sent.push(body)
        return { status: 201 }
      },
      localHosts,
    )
  }
  expect(sent).toHaveLength(5)
  expect(decryptPayload(sent[0], keys)).toMatchObject({
    title: 'Tsumiki',
    url: '/settings#notifications',
    tag: 'tsumiki-test',
    renotify: true,
  })
  await expect(
    managePush(
      guest,
      { action: 'test', workspaceId: sharedWorkspaceId, endpoint },
      async () => ({ status: 201 }),
      localHosts,
    ),
  ).rejects.toThrow(/Too many test notifications/)
})

test('H1: shared browser endpoint transfers cleanly between accounts and expires with session', async () => {
  const {
    instance,
    owner,
    guest,
    outsider,
    guestId,
    outsiderWorkspaceId,
    sharedWorkspaceId,
    projectId,
    todoStatusId,
  } = await setupShared()
  const keys = makeClientKeys()
  const endpoint = 'http://127.0.0.1:49155/push/shared-browser'

  // Guest subscribes on this browser.
  await managePush(
    guest,
    {
      action: 'subscribe',
      workspaceId: sharedWorkspaceId,
      subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
    },
    undefined,
    localHosts,
  )
  expect(instance.db.select().from(pushSubscription).all()).toHaveLength(1)

  // Outsider subscribes from the same browser endpoint -> replaces guest's row globally.
  await managePush(
    outsider,
    {
      action: 'subscribe',
      workspaceId: outsiderWorkspaceId,
      subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
    },
    undefined,
    localHosts,
  )
  const rows = instance.db.select().from(pushSubscription).all()
  expect(rows).toHaveLength(1)
  expect(rows[0].userId).not.toBe(guestId)

  // Guest's status reports unregistered.
  const guestStatus = await managePush(
    guest,
    { action: 'status', workspaceId: sharedWorkspaceId, endpoint },
    undefined,
    localHosts,
  )
  expect(guestStatus).toMatchObject({ count: 0, registered: false })

  // Deleting the session (sign-out) cascades and removes the subscription automatically.
  const subSessionId = rows[0].sessionId!
  instance.db.delete(session).where(eq(session.id, subSessionId)).run()
  expect(instance.db.select().from(pushSubscription).all()).toHaveLength(0)

  // Finding 1: An idle session (expiresAt in the past, user hasn't signed out) still receives push alerts.
  const idleEndpoint = 'http://127.0.0.1:49155/push/idle-8-days'
  await managePush(
    guest,
    {
      action: 'subscribe',
      workspaceId: sharedWorkspaceId,
      subscription: { endpoint: idleEndpoint, p256dh: keys.p256dh, auth: keys.authB64 },
    },
    undefined,
    localHosts,
  )
  const [guestSub] = instance.db.select().from(pushSubscription).all()
  const eightDaysLater = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000)
  await projectAction(owner, sharedWorkspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Idle PWA alert',
      body: 'Hey @guest@example.org',
      statusId: todoStatusId,
      priority: 'None',
      effort: null,
      assigneeId: null,
      labelIds: [],
    },
  })
  let idleDelivered = 0
  await flushPushDeliveries(
    instance.db,
    instance.env,
    eightDaysLater,
    async () => {
      idleDelivered++
      return { status: 201 }
    },
    undefined,
    localHosts,
  )
  expect(idleDelivered).toBe(1)
  expect(instance.db.select().from(pushSubscription).all()).toHaveLength(1)

  // M-1: After an idle session expires and the user signs in with a new session S2,
  // calling status(endpoint) re-binds the subscription to S2 so signing out of S2 deletes it.
  const oldSessionId = guestSub.sessionId!
  instance.db
    .update(session)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(session.id, oldSessionId))
    .run()
  const newSessionId = 'session-s2-' + Date.now()
  instance.db
    .insert(session)
    .values({
      id: newSessionId,
      token: 'tok-' + newSessionId,
      userId: guestId,
      activeOrganizationId: sharedWorkspaceId,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .run()
  // Authenticate guest with the renewed session S2.
  const guestS2 = {
    ...guest,
    auth: {
      ...guest.auth,
      api: {
        ...guest.auth.api,
        getSession: async () => ({
          session: {
            id: newSessionId,
            userId: guestId,
            activeOrganizationId: sharedWorkspaceId,
          },
          user: { id: guestId, name: 'Guest', email: 'guest@example.org' },
        }),
      },
    } as typeof guest.auth,
  }
  const renewed = await managePush(
    guestS2,
    { action: 'status', workspaceId: sharedWorkspaceId, endpoint: idleEndpoint },
    undefined,
    localHosts,
  )
  expect(renewed).toMatchObject({ count: 1, registered: true })
  expect(instance.db.select().from(pushSubscription).all()[0].sessionId).toBe(newSessionId)
  // Deleting S2 (sign-out) cascades and removes the subscription cleanly even while S1 row remains.
  instance.db.delete(session).where(eq(session.id, newSessionId)).run()
  expect(instance.db.select().from(pushSubscription).all()).toHaveLength(0)
})

test('H2: corrupted subscriptions are pruned instead of retrying forever and VAPID rotation recovers', async () => {
  const { instance, owner, guest, sharedWorkspaceId, projectId, todoStatusId } = await setupShared()
  const keys = makeClientKeys()
  const endpoint = 'http://127.0.0.1:49156/push/corrupt'
  await managePush(
    guest,
    {
      action: 'subscribe',
      workspaceId: sharedWorkspaceId,
      subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
    },
    undefined,
    localHosts,
  )
  // Corrupt the stored secret so unsealSubscription throws.
  const [sub] = instance.db.select().from(pushSubscription).all()
  instance.db
    .update(pushSubscription)
    .set({ secret: 'not-valid-ciphertext' })
    .where(eq(pushSubscription.id, sub.id))
    .run()

  await projectAction(owner, sharedWorkspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Corrupt secret test',
      body: 'Hey @guest@example.org',
      statusId: todoStatusId,
      priority: 'None',
      effort: null,
      assigneeId: null,
      labelIds: [],
    },
  })
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(1)

  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(Date.now() + 1000),
    async () => ({ status: 201 }),
    undefined,
    localHosts,
  )
  // Corrupted subscription and its delivery are removed cleanly on the first flush.
  expect(instance.db.select().from(pushSubscription).all()).toHaveLength(0)
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(0)

  // Rotating TSUMIKI_SECRET regenerates VAPID keys and clears old subscriptions instead of breaking forever.
  const oldPublic = getVapidKeys(instance.db, instance.env).publicKey
  await managePush(
    guest,
    {
      action: 'subscribe',
      workspaceId: sharedWorkspaceId,
      subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
    },
    undefined,
    localHosts,
  )
  const rotatedEnv = readEnv({
    TSUMIKI_SECRET: 'r'.repeat(32),
    TSUMIKI_URL: instance.env.TSUMIKI_URL,
  })
  const regenerated = getVapidKeys(instance.db, rotatedEnv)
  expect(regenerated.publicKey).not.toBe(oldPublic)
  expect(instance.db.select().from(pushSubscription).all()).toHaveLength(0)
})

test('H3, M3, M5, M6: preserves mentions/reminders, bounds long titles, handles permanent errors and drops stale retries', async () => {
  const { instance, owner, guest, sharedWorkspaceId, projectId, todoStatusId } = await setupShared()
  const keys = makeClientKeys()
  const endpoint = 'http://127.0.0.1:49157/push/guest-rich'
  await managePush(
    guest,
    {
      action: 'subscribe',
      workspaceId: sharedWorkspaceId,
      subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
    },
    undefined,
    localHosts,
  )

  // M3 + H3: 5,000-char title with a mention followed immediately by a comment keeps the mention & renotify.
  const longTitle = 'Long title ' + 'x'.repeat(5000)
  const issueId = await projectAction(owner, sharedWorkspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: longTitle,
      body: 'Please check @guest@example.org',
      statusId: todoStatusId,
      priority: 'High',
      effort: null,
      assigneeId: null,
      labelIds: [],
    },
  })
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId,
    body: 'Follow-up comment',
  })

  // Also trigger a reminder for guest on the same issue; it must keep its own tag & high urgency.
  const fireAt = new Date(Date.now() - 10_000)
  await projectAction(guest, sharedWorkspaceId, {
    action: 'update',
    projectId,
    issueId,
    fields: { reminders: [{ kind: 'absolute', at: fireAt.toISOString() }] },
  })
  deliverDue(instance.db, new Date())

  const delivered: Array<{
    urgency?: string
    payload: ReturnType<typeof decryptPayload>
  }> = []
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(Date.now() + 1000),
    async (_url, headers, body) => {
      expect(body.byteLength).toBeLessThanOrEqual(4096)
      delivered.push({ urgency: headers.urgency, payload: decryptPayload(body, keys) })
      return { status: 201 }
    },
    undefined,
    localHosts,
  )

  expect(delivered).toHaveLength(2)
  const mentionPush = delivered.find((d) => d.payload.tag === `issue:${issueId}`)
  const reminderPush = delivered.find((d) => d.payload.tag === `reminder:${issueId}`)
  expect(mentionPush?.payload).toMatchObject({
    body: expect.stringContaining('mentioned you'),
    renotify: true,
  })
  expect(reminderPush).toMatchObject({
    urgency: 'high',
    payload: expect.objectContaining({
      body: 'Reminder',
      renotify: true,
    }),
  })

  // M6: If an older push fails transiently (attempts > 0) and a newer comment arrives, the stale retry is dropped.
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId,
    body: 'First comment (will fail)',
  })
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(Date.now() + 1000),
    async () => ({ status: 503 }),
    undefined,
    localHosts,
  )
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(1)
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId,
    body: 'Newer comment replaces retry',
  })
  const pendingRows = instance.db.select().from(pushDelivery).all()
  expect(pendingRows).toHaveLength(1)
  expect(pendingRows[0].body).toContain('Newer comment replaces retry')
  expect(pendingRows[0].attempts).toBe(0)
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(Date.now() + 1000),
    async () => ({ status: 201 }),
    undefined,
    localHosts,
  )
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(0)

  // Finding 2: control-character flooded titles must never bloat JSON past 3993 bytes or delete subscriptions.
  const hostileIssueId = await projectAction(owner, sharedWorkspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: '\u0001'.repeat(900) + 'Safe title',
      body: 'Hey @guest@example.org ' + '\u0002'.repeat(900),
      statusId: todoStatusId,
      priority: 'None',
      effort: null,
      assigneeId: null,
      labelIds: [],
    },
  })
  const hostileDelivered: ReturnType<typeof decryptPayload>[] = []
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(Date.now() + 1000),
    async (_url, _headers, body) => {
      expect(body.byteLength).toBeLessThanOrEqual(4096)
      hostileDelivered.push(decryptPayload(body, keys))
      return { status: 201 }
    },
    undefined,
    localHosts,
  )
  expect(hostileDelivered).toHaveLength(1)
  expect(hostileDelivered[0].title).toContain('Safe title')
  expect(instance.db.select().from(pushSubscription).all()).toHaveLength(1)

  // Finding 3 + L-b: A retrying mention (429 with Retry-After) followed by a lower-priority comment
  // preserves the mention & renotify, and per-subscription Retry-After blocks new events during backoff.
  const state = pushLanes()
  const t0 = new Date(Date.now() + 5000)
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId: hostileIssueId,
    body: 'Urgent ping @guest@example.org',
  })
  await flushPushDeliveries(
    instance.db,
    instance.env,
    t0,
    async () => ({ status: 429, retryAfter: '120' }),
    state,
    localHosts,
  )
  // A lower-priority comment arrives while the mention is retrying.
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId: hostileIssueId,
    body: 'Minor follow-up',
  })
  const mergedPending = instance.db.select().from(pushDelivery).all()
  expect(mergedPending).toHaveLength(1)
  expect(mergedPending[0].kind).toBe('mention')
  expect(mergedPending[0].renotify).toBe(true)
  expect(mergedPending[0].attempts).toBe(0)

  // During the 120s Retry-After window, even a newly queued delivery for this subscription is held back (L-b).
  let duringBackoff = 0
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(t0.getTime() + 30_000),
    async () => {
      duringBackoff++
      return { status: 201 }
    },
    state,
    localHosts,
  )
  expect(duringBackoff).toBe(0)

  // Once the 120s Retry-After elapses, the preserved mention delivers cleanly.
  const afterBackoff: ReturnType<typeof decryptPayload>[] = []
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(t0.getTime() + 125_000),
    async (_url, _headers, body) => {
      afterBackoff.push(decryptPayload(body, keys))
      return { status: 201 }
    },
    state,
    localHosts,
  )
  expect(afterBackoff).toHaveLength(1)
  expect(afterBackoff[0]).toMatchObject({
    body: expect.stringContaining('mentioned you'),
    renotify: true,
  })

  // L-1: A retrying mention that is read before a new comment arrives must NOT swallow the unread comment.
  const t1 = new Date(t0.getTime() + 140_000)
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId: hostileIssueId,
    body: 'Retry mention @guest@example.org',
  })
  await flushPushDeliveries(
    instance.db,
    instance.env,
    t1,
    async () => ({ status: 503 }),
    state,
    localHosts,
  )
  await inboxAction(guest, sharedWorkspaceId, { action: 'readAll' })
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId: hostileIssueId,
    body: 'Fresh unread comment',
  })
  const unreadDelivered: ReturnType<typeof decryptPayload>[] = []
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(t1.getTime() + 1000),
    async (_url, _headers, body) => {
      unreadDelivered.push(decryptPayload(body, keys))
      return { status: 201 }
    },
    state,
    localHosts,
  )
  expect(unreadDelivered).toHaveLength(1)
  expect(unreadDelivered[0].body).toContain('Fresh unread comment')

  // L-2: A comment arriving while a mention is actively in-flight does not duplicate the mention or drop the comment.
  const t2 = new Date(t1.getTime() + 10_000)
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId: hostileIssueId,
    body: 'In-flight mention @guest@example.org',
  })
  const inFlightDelivered: ReturnType<typeof decryptPayload>[] = []
  await flushPushDeliveries(
    instance.db,
    instance.env,
    t2,
    async (_url, _headers, body) => {
      const payload = decryptPayload(body, keys)
      if (payload.body.includes('In-flight mention')) {
        // Enqueue a new comment while this HTTP push request is still in-flight.
        await projectAction(owner, sharedWorkspaceId, {
          action: 'comment',
          projectId,
          issueId: hostileIssueId,
          body: 'Concurrent comment during send',
        })
      }
      inFlightDelivered.push(payload)
      return { status: 201 }
    },
    state,
    localHosts,
  )
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(t2.getTime() + 1000),
    async (_url, _headers, body) => {
      inFlightDelivered.push(decryptPayload(body, keys))
      return { status: 201 }
    },
    state,
    localHosts,
  )
  expect(inFlightDelivered.map((p) => p.body)).toEqual([
    expect.stringContaining('In-flight mention'),
    expect.stringContaining('Concurrent comment during send'),
  ])

  // M5 + Finding 4: Permanent HTTP 403 records lastError without deleting the subscription,
  // and status exposes lastError so the client keeps open-tab fallback active.
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId,
    body: 'Triggers 403',
  })
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(t2.getTime() + 5000),
    async () => ({ status: 403 }),
    state,
    localHosts,
  )
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(0)
  const statusAfter403 = await managePush(
    guest,
    { action: 'status', workspaceId: sharedWorkspaceId, endpoint },
    undefined,
    localHosts,
  )
  expect(statusAfter403).toMatchObject({
    registered: true,
    lastError: expect.stringContaining('403'),
  })

  // Muting comments for browser prevents push delivery; readAll skips pending delivery; 410 removes sub.
  await notificationPreferences(guest, sharedWorkspaceId, { browser: { comment: false } })
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId,
    body: 'Muted comment',
  })
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(0)

  await notificationPreferences(guest, sharedWorkspaceId, { browser: { comment: true } })
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId,
    body: 'Already read',
  })
  await inboxAction(guest, sharedWorkspaceId, { action: 'readAll' })
  let called = 0
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(Date.now() + 1000),
    async () => {
      called++
      return { status: 201 }
    },
    undefined,
    localHosts,
  )
  expect(called).toBe(0)

  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId,
    body: 'Triggers 410 cleanup',
  })
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(Date.now() + 1000),
    async () => ({ status: 410 }),
    undefined,
    localHosts,
  )
  expect(instance.db.select().from(pushSubscription).all()).toHaveLength(0)
})

test('M2: per-user subscription cap evicts oldest device and member removal drops queued pushes', async () => {
  const { instance, owner, guest, guestId, sharedWorkspaceId, projectId, todoStatusId } =
    await setupShared()
  const keys = makeClientKeys()

  // Subscribe maxSubscriptionsPerUser + 2 devices; only maxSubscriptionsPerUser remain.
  for (let i = 0; i < maxSubscriptionsPerUser + 2; i++) {
    await managePush(
      guest,
      {
        action: 'subscribe',
        workspaceId: sharedWorkspaceId,
        subscription: {
          endpoint: `http://127.0.0.1:49158/push/dev-${i}`,
          p256dh: keys.p256dh,
          auth: keys.authB64,
        },
      },
      undefined,
      localHosts,
    )
  }
  expect(instance.db.select().from(pushSubscription).all()).toHaveLength(maxSubscriptionsPerUser)
  // First device was evicted, latest device is registered.
  expect(
    (
      await managePush(
        guest,
        {
          action: 'status',
          workspaceId: sharedWorkspaceId,
          endpoint: 'http://127.0.0.1:49158/push/dev-0',
        },
        undefined,
        localHosts,
      )
    ).registered,
  ).toBe(false)
  expect(
    (
      await managePush(
        guest,
        {
          action: 'status',
          workspaceId: sharedWorkspaceId,
          endpoint: `http://127.0.0.1:49158/push/dev-${maxSubscriptionsPerUser + 1}`,
        },
        undefined,
        localHosts,
      )
    ).registered,
  ).toBe(true)

  // Member removal drops queued pushes before delivery.
  await projectAction(owner, sharedWorkspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Private update',
      body: 'Hey @guest@example.org',
      statusId: todoStatusId,
      priority: 'None',
      effort: null,
      assigneeId: null,
      labelIds: [],
    },
  })
  const members = (await accountView(owner)).account!.members
  const guestMember = members.find((m) => m.userId === guestId)!
  await workspaceAction(owner, {
    action: 'remove',
    workspaceId: sharedWorkspaceId,
    memberId: guestMember.id,
  })
  let called = 0
  // One flush serves at most 3 lanes per user (M2), leaving 12 for subsequent ticks.
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(Date.now() + 1000),
    async () => {
      called++
      return { status: 201 }
    },
    undefined,
    localHosts,
  )
  expect(called).toBe(0)
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(maxSubscriptionsPerUser - 3)
  while (instance.db.select().from(pushDelivery).all().length > 0) {
    await flushPushDeliveries(
      instance.db,
      instance.env,
      new Date(Date.now() + 1000),
      async () => {
        called++
        return { status: 201 }
      },
      undefined,
      localHosts,
    )
  }
  expect(called).toBe(0)
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(0)
})

test('N-5: 410 push failure notifies only the subscription owner over SSE', async () => {
  const { instance, owner, guest, sharedWorkspaceId, projectId, todoStatusId } = await setupShared()
  const keys = makeClientKeys()
  const endpoint = 'http://127.0.0.1:49159/push/sse-410'
  await managePush(
    guest,
    {
      action: 'subscribe',
      workspaceId: sharedWorkspaceId,
      subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
    },
    undefined,
    localHosts,
  )

  const guestAbort = new AbortController()
  const ownerAbort = new AbortController()
  const guestRes = await workspaceStream(guest, sharedWorkspaceId, guestAbort.signal)
  const ownerRes = await workspaceStream(owner, sharedWorkspaceId, ownerAbort.signal)
  const guestReader = guestRes.body!.getReader()
  const ownerReader = ownerRes.body!.getReader()
  const decoder = new TextDecoder()

  try {
    // Consume initial `ready` frames.
    expect(decoder.decode((await guestReader.read()).value)).toContain('data: ready')
    expect(decoder.decode((await ownerReader.read()).value)).toContain('data: ready')

    await projectAction(owner, sharedWorkspaceId, {
      action: 'issue',
      projectId,
      fields: {
        title: 'Triggers 410 SSE notice',
        body: 'Ping @guest@example.org',
        statusId: todoStatusId,
        priority: 'None',
        effort: null,
        assigneeId: null,
        labelIds: [],
      },
    })
    // Consume `changed` from projectAction.
    expect(decoder.decode((await guestReader.read()).value)).toContain('data: changed')
    expect(decoder.decode((await ownerReader.read()).value)).toContain('data: changed')

    await flushPushDeliveries(
      instance.db,
      instance.env,
      new Date(Date.now() + 1000),
      async () => ({ status: 410 }),
      undefined,
      localHosts,
    )
    // Guest receives `data: push-changed` so open tabs immediately update; owner receives nothing.
    expect(decoder.decode((await guestReader.read()).value)).toContain('data: push-changed')
    const ownerNext = await Promise.race([
      ownerReader.read().then((r) => decoder.decode(r.value)),
      new Promise<string>((resolve) => setTimeout(() => resolve('timeout'), 150)),
    ])
    expect(ownerNext).toBe('timeout')
  } finally {
    guestAbort.abort()
    ownerAbort.abort()
  }
})
