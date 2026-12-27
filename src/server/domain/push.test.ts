import { createDecipheriv, createECDH, hkdfSync } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { expect, test } from 'vitest'
import { inviteSchema } from '../../lib/workspace'
import { cookies, testInstance } from '../auth/test-support'
import { pushDelivery, pushSubscription, vapidKey } from '../db/schema'
import { flushPushDeliveries } from '../jobs/push'
import { inboxAction } from './inbox'
import { notificationPreferences } from './preferences'
import { projectAction, projectView } from './projects'
import { getVapidKeys, managePush } from './push'
import { accountView, workspaceAction, WorkspaceError } from './workspaces'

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
): { title: string; body: string; url: string; tag?: string } {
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

test('managePush enforces workspace isolation, encrypts secrets and validates endpoints', async () => {
  const { instance, guest, outsider, guestPersonalId, outsiderWorkspaceId, sharedWorkspaceId } =
    await setupShared()
  const keys = makeClientKeys()
  const endpoint = 'http://127.0.0.1:49152/push/guest-1'

  // Outsider cannot use a workspace they do not belong to.
  await expect(
    managePush(outsider, { action: 'status', workspaceId: sharedWorkspaceId }),
  ).rejects.toThrow(WorkspaceError)
  await expect(
    managePush(outsider, { action: 'status', workspaceId: guestPersonalId }),
  ).rejects.toThrow(WorkspaceError)

  // Invalid keys and disallowed endpoints are rejected.
  await expect(
    managePush(guest, {
      action: 'subscribe',
      workspaceId: sharedWorkspaceId,
      subscription: { endpoint, p256dh: 'short', auth: keys.authB64 },
    }),
  ).rejects.toThrow(WorkspaceError)
  await expect(
    managePush(guest, {
      action: 'subscribe',
      workspaceId: sharedWorkspaceId,
      subscription: {
        endpoint: 'http://169.254.169.254/latest/meta-data',
        p256dh: keys.p256dh,
        auth: keys.authB64,
      },
    }),
  ).rejects.toThrow(WorkspaceError)

  // Subscribing stores encrypted secrets and marks the browser channel configured.
  const subscribed = await managePush(guest, {
    action: 'subscribe',
    workspaceId: sharedWorkspaceId,
    subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
  })
  expect(subscribed.count).toBe(1)
  expect(Buffer.from(subscribed.publicKey, 'base64url').length).toBe(65)
  expect(getVapidKeys(instance.db, instance.env).publicKey).toBe(subscribed.publicKey)

  const storedVapid = instance.db.select().from(vapidKey).where(eq(vapidKey.id, 1)).get()!
  expect(storedVapid.privateKey).not.toContain('BEGIN PRIVATE KEY')

  const storedSub = instance.db.select().from(pushSubscription).all()
  expect(storedSub).toHaveLength(1)
  expect(storedSub[0].secret).not.toContain(endpoint)
  expect(storedSub[0].secret).not.toContain(keys.p256dh)

  const prefs = await notificationPreferences(guest, sharedWorkspaceId)
  expect(prefs.configured).toContain('browser')

  // Outsider cannot unsubscribe or test guest's subscription even if they guess the endpoint.
  await managePush(outsider, {
    action: 'unsubscribe',
    workspaceId: outsiderWorkspaceId,
    endpoint,
  })
  expect(
    (await managePush(guest, { action: 'status', workspaceId: sharedWorkspaceId })).count,
  ).toBe(1)
  await expect(
    managePush(outsider, {
      action: 'test',
      workspaceId: outsiderWorkspaceId,
      endpoint,
    }),
  ).rejects.toThrow(WorkspaceError)

  // Sending a test push delivers encrypted payload and updates lastSentAt.
  const sent: Buffer[] = []
  await managePush(
    guest,
    { action: 'test', workspaceId: sharedWorkspaceId, endpoint },
    async (_url, headers, body) => {
      expect(headers['content-encoding']).toBe('aes128gcm')
      expect(headers.authorization).toMatch(/^vapid t=.+, k=/)
      sent.push(body)
      return 201
    },
  )
  expect(sent).toHaveLength(1)
  expect(decryptPayload(sent[0], keys)).toMatchObject({
    title: 'Tsumiki',
    url: '/settings#notifications',
    tag: 'tsumiki-test',
  })

  // Unsubscribing removes the device.
  const unsubscribed = await managePush(guest, {
    action: 'unsubscribe',
    workspaceId: sharedWorkspaceId,
    endpoint,
  })
  expect(unsubscribed.count).toBe(0)
})

test('flushPushDeliveries delivers encrypted notifications, respects preferences and prunes 410s', async () => {
  const { instance, owner, guest, sharedWorkspaceId, projectId, todoStatusId } = await setupShared()
  const keys = makeClientKeys()
  const endpoint = 'http://127.0.0.1:49153/push/guest-2'
  await managePush(guest, {
    action: 'subscribe',
    workspaceId: sharedWorkspaceId,
    subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
  })

  // Trigger a mention notification in the shared workspace.
  const issueId = await projectAction(owner, sharedWorkspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Fix mobile push',
      body: 'Please check @guest@example.org',
      statusId: todoStatusId,
      priority: 'High',
      effort: null,
      assigneeId: null,
      labelIds: [],
    },
  })

  const delivered: ReturnType<typeof decryptPayload>[] = []
  await flushPushDeliveries(
    instance.db,
    instance.env,
    new Date(Date.now() + 1000),
    async (_url, _headers, body) => {
      delivered.push(decryptPayload(body, keys))
      return 201
    },
  )
  expect(delivered).toHaveLength(1)
  expect(delivered[0]).toMatchObject({
    title: 'WEB-1 · Fix mobile push',
    body: expect.stringContaining('mentioned you'),
    url: `/issues?project=${projectId}&issue=${issueId}&workspace=${sharedWorkspaceId}`,
    tag: `issue:${issueId}`,
  })
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(0)

  // Muting comments for browser prevents push delivery even if inbox is still enabled.
  await notificationPreferences(guest, sharedWorkspaceId, {
    browser: { comment: false },
  })
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId,
    body: 'Quiet comment',
  })
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(0)

  // Re-enabling comments and marking read before flush skips sending.
  await notificationPreferences(guest, sharedWorkspaceId, {
    browser: { comment: true },
  })
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId,
    body: 'Already seen',
  })
  await inboxAction(guest, sharedWorkspaceId, { action: 'readAll' })
  await flushPushDeliveries(instance.db, instance.env, new Date(Date.now() + 1000), async () => {
    delivered.push({ title: 'unexpected', body: '', url: '' })
    return 201
  })
  expect(delivered).toHaveLength(1)

  // HTTP 410 Gone removes the expired subscription automatically.
  await projectAction(owner, sharedWorkspaceId, {
    action: 'comment',
    projectId,
    issueId,
    body: 'Triggers 410 cleanup',
  })
  await flushPushDeliveries(instance.db, instance.env, new Date(Date.now() + 1000), async () => 410)
  expect(instance.db.select().from(pushSubscription).all()).toHaveLength(0)
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(0)
})

test('flushPushDeliveries drops pending push deliveries if a member loses workspace access', async () => {
  const { instance, owner, guest, guestId, sharedWorkspaceId, projectId, todoStatusId } =
    await setupShared()
  const keys = makeClientKeys()
  const endpoint = 'http://127.0.0.1:49154/push/guest-3'
  await managePush(guest, {
    action: 'subscribe',
    workspaceId: sharedWorkspaceId,
    subscription: { endpoint, p256dh: keys.p256dh, auth: keys.authB64 },
  })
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
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(1)

  // Remove guest before flush runs.
  const members = (await accountView(owner)).account!.members
  const guestMember = members.find((m) => m.userId === guestId)!
  await workspaceAction(owner, {
    action: 'remove',
    workspaceId: sharedWorkspaceId,
    memberId: guestMember.id,
  })

  let called = 0
  await flushPushDeliveries(instance.db, instance.env, new Date(Date.now() + 1000), async () => {
    called++
    return 201
  })
  expect(called).toBe(0)
  expect(instance.db.select().from(pushDelivery).all()).toHaveLength(0)
})
