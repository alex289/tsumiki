import { expect, test } from 'vitest'
import { eq } from 'drizzle-orm'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, workspaceAction, WorkspaceError } from './workspaces'
import { projectAction, projectView } from './projects'
import { notificationPreferences } from './preferences'
import { browserNotifications, inboxAction } from './inbox'
import { inviteSchema } from '../../lib/workspace'
import { deliverDue } from '../jobs/reminders'
import { runTool, type Agent } from './agents'
import { notification } from '../db/schema'

async function setupShared() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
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
    ownerPersonalId: ownerAccount.active.id,
    guestPersonalId: guestAccount.active.id,
    outsiderWorkspaceId: outsiderAccount.active.id,
    sharedWorkspaceId,
    projectId,
    todoStatusId: statuses[1].id,
  }
}

test('browserNotifications enforces workspace isolation and never leaks private fields', async () => {
  const {
    owner,
    guest,
    outsider,
    guestId,
    guestPersonalId,
    outsiderWorkspaceId,
    sharedWorkspaceId,
    projectId,
    todoStatusId,
  } = await setupShared()

  // Outsider cannot query a workspace they do not belong to.
  await expect(browserNotifications(outsider, sharedWorkspaceId)).rejects.toThrow(WorkspaceError)
  await expect(browserNotifications(outsider, sharedWorkspaceId, new Date(0))).rejects.toThrow(
    WorkspaceError,
  )
  await expect(browserNotifications(guest, outsiderWorkspaceId)).rejects.toThrow(WorkspaceError)

  const before = new Date(Date.now() - 1000)
  const issueId = await projectAction(owner, sharedWorkspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Fix login',
      body: 'Please check this',
      statusId: todoStatusId,
      priority: 'High',
      effort: null,
      assigneeId: guestId,
      labelIds: [],
    },
  })

  // Outsider sees nothing in their own workspace.
  expect((await browserNotifications(outsider, outsiderWorkspaceId, before)).entries).toEqual([])
  // Owner did not notify themselves.
  expect((await browserNotifications(owner, sharedWorkspaceId, before)).entries).toEqual([])

  // Guest sees the notification even when switched to their personal workspace.
  await workspaceAction(guest, { action: 'switch', workspaceId: guestPersonalId })
  const { entries } = await browserNotifications(guest, guestPersonalId, before)
  expect(entries).toHaveLength(1)
  expect(entries[0]).toMatchObject({
    workspaceId: sharedWorkspaceId,
    workspaceName: 'Shared',
    projectId,
    project: 'Website',
    issueId,
    docId: null,
    kind: 'assigned',
    count: 1,
    title: 'Fix login',
    key: 'WEB-1',
  })
  expect('invitationId' in entries[0]).toBe(false)
  expect('deliveryKey' in entries[0]).toBe(false)

  // Removing guest from Shared immediately hides notifications from that workspace.
  const guestMember = (await accountView(owner)).account!.members.find((m) => m.userId === guestId)!
  await workspaceAction(owner, {
    action: 'remove',
    workspaceId: sharedWorkspaceId,
    memberId: guestMember.id,
  })
  expect((await browserNotifications(guest, guestPersonalId, before)).entries).toEqual([])
})

test('browserNotifications baseline returns no entries and only returns unread notifications after since', async () => {
  const { owner, guest, guestId, sharedWorkspaceId, projectId, todoStatusId } = await setupShared()

  const before = new Date(Date.now() - 1000)
  await projectAction(owner, sharedWorkspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Existing unread',
      body: '',
      statusId: todoStatusId,
      priority: 'None',
      effort: null,
      assigneeId: guestId,
      labelIds: [],
    },
  })

  // Baseline call without `since` returns empty entries and an ISO timestamp.
  const baseline = await browserNotifications(guest, sharedWorkspaceId)
  expect(baseline.entries).toEqual([])
  expect(Number.isNaN(Date.parse(baseline.now))).toBe(false)

  // Querying with `before` returns the unread notification.
  const first = await browserNotifications(guest, sharedWorkspaceId, before)
  expect(first.entries).toHaveLength(1)

  // Marking the notification read hides it from browserNotifications.
  await inboxAction(guest, sharedWorkspaceId, { action: 'read', id: first.entries[0].id })
  const afterRead = await browserNotifications(guest, sharedWorkspaceId, before)
  expect(afterRead.entries).toEqual([])
})

test('browserNotifications filters by browser preferences independently of inbox', async () => {
  const { instance, owner, guest, guestId, sharedWorkspaceId, projectId, todoStatusId } =
    await setupShared()

  // Disable `assigned` in inbox, keep it enabled in browser.
  await notificationPreferences(guest, sharedWorkspaceId, {
    inbox: { assigned: false },
    browser: { assigned: true, reminder: false },
  })

  const before = new Date(Date.now() - 1000)
  await projectAction(owner, sharedWorkspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Browser only assignment',
      body: '',
      statusId: todoStatusId,
      priority: 'None',
      effort: null,
      assigneeId: guestId,
      labelIds: [],
    },
  })

  // Hidden from inbox, delivered to browser.
  const inbox = await projectView(guest, { workspaceId: sharedWorkspaceId, inbox: true })
  expect(inbox.unread).toBe(0)
  expect(inbox.entries.filter((e) => e.event.kind === 'assigned')).toEqual([])

  const result = await browserNotifications(guest, sharedWorkspaceId, before)
  expect(result.entries).toHaveLength(1)
  expect(result.entries[0]).toMatchObject({
    kind: 'assigned',
    title: 'Browser only assignment',
  })

  // Reminders are disabled for browser but still enabled for inbox.
  const remindAt = new Date(Date.now() + 10)
  await projectAction(guest, sharedWorkspaceId, {
    action: 'todo',
    fields: {
      title: 'Inbox only reminder',
      reminders: [{ kind: 'absolute', at: remindAt.toISOString() }],
    },
  })
  deliverDue(instance.db, remindAt)

  const inboxAfterReminder = await projectView(guest, {
    workspaceId: sharedWorkspaceId,
    inbox: true,
  })
  expect(inboxAfterReminder.unread).toBe(1)
  expect(inboxAfterReminder.entries[0].event.kind).toBe('reminder')

  // Browser feed still contains only the assignment, not the muted reminder.
  const browserAfterReminder = await browserNotifications(guest, sharedWorkspaceId, before)
  expect(browserAfterReminder.entries.map((e) => e.kind)).toEqual(['assigned'])
})

test('multi-kind events honor disjoint inbox and browser preferences without altering inbox', async () => {
  const { instance, owner, ownerId, guestId, sharedWorkspaceId } = await setupShared()

  // Owner mutes `mention` in inbox (keeps `assigned`) and mutes `assigned` in browser (keeps `mention`).
  await notificationPreferences(owner, sharedWorkspaceId, {
    inbox: { mention: false, assigned: true, agent: false },
    browser: { mention: true, assigned: false, agent: false },
  })

  const issueId = await projectAction(owner, sharedWorkspaceId, {
    action: 'todo',
    fields: { title: 'Review spec' },
  })

  const before = new Date(Date.now() - 1000)
  const agent: Agent = {
    userId: guestId,
    workspaceIds: [sharedWorkspaceId],
    projectId: null,
    scopes: ['read', 'write'],
    origin: { source: 'mcp', clientName: 'Claude' },
  }
  runTool(instance.db, agent, 'update_issue', {
    issueId,
    title: 'Review spec @owner@example.org',
    assigneeId: ownerId,
  })

  // Inbox gets only the `assigned` row without leaking muted `mention` into `included`.
  const inbox = await projectView(owner, { workspaceId: sharedWorkspaceId, inbox: true })
  expect(inbox.entries).toHaveLength(1)
  expect(inbox.entries[0].event).toMatchObject({
    kind: 'assigned',
    included: ['assigned'],
  })

  // Browser gets only the `mention` row with the mention description.
  const browser = await browserNotifications(owner, sharedWorkspaceId, before)
  expect(browser.entries).toHaveLength(1)
  expect(browser.entries[0]).toMatchObject({
    kind: 'mention',
    clientName: 'Claude',
  })
  expect(browser.entries[0].description).toContain('@owner@example.org')

  // Cleanly confirm inbox table has both the visible inbox row and hidden browser row.
  const rows = instance.db.select().from(notification).where(eq(notification.userId, ownerId)).all()
  expect(rows.filter((r) => r.inbox)).toHaveLength(1)
  expect(rows.filter((r) => !r.inbox)).toHaveLength(1)
})
