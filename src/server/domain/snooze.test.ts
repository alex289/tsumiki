import { eq } from 'drizzle-orm'
import { expect, test } from 'vitest'
import { inviteSchema } from '../../lib/workspace'
import { cookies, testInstance } from '../auth/test-support'
import { notification } from '../db/schema'
import { deliverDue } from '../jobs/reminders'
import { inboxAction } from './inbox'
import { projectAction, projectBatch, projectView } from './projects'
import { changeView } from './views'
import { accountView, WorkspaceError, workspaceAction } from './workspaces'

async function setup() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const owner = { ...instance, headers: cookies(await instance.signup('owner@example.org')) }
  const member = { ...instance, headers: cookies(await instance.signup('member@example.org')) }
  const stranger = { ...instance, headers: cookies(await instance.signup('stranger@example.org')) }
  await workspaceAction(owner, { action: 'create', name: 'Team' })
  const ownerAccount = (await accountView(owner)).account!
  const workspaceId = ownerAccount.active.id
  const { link } = await workspaceAction(owner, {
    action: 'invite',
    workspaceId,
    email: 'member@example.org',
    role: 'member',
  })
  await workspaceAction(member, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  const memberAccount = (await accountView(member)).account!
  const projectId = await projectAction(owner, workspaceId, {
    action: 'project',
    name: 'Site',
    key: 'WEB',
    effortMode: 'points',
  })
  const view = await projectView(owner, { workspaceId, projectId })
  const doneStatus = view.statuses.find((s) => s.category === 'Done')!.id
  const todoStatus = view.statuses.find((s) => s.category === 'Todo')!.id
  return {
    owner,
    member,
    stranger,
    workspaceId,
    projectId,
    ownerId: ownerAccount.id,
    memberId: memberAccount.id,
    doneStatus,
    todoStatus,
  }
}

test('issues and todos can be snoozed for a time or indefinitely, reject invalid states, and respect workspace isolation', async () => {
  const { owner, stranger, workspaceId, projectId, ownerId, doneStatus } = await setup()
  const issueId = await projectAction(owner, workspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Wait for vendor',
      body: '',
      priority: 'Medium',
      effort: null,
      assigneeId: ownerId,
      labelIds: [],
      dueDate: '2000-01-01',
    },
  })
  const todoId = await projectAction(owner, workspaceId, {
    action: 'todo',
    fields: { title: 'Renew domain', assigneeId: ownerId, dueDate: '2000-01-01' },
  })

  // Before snoozing: counts include both overdue items and open project issue.
  const before = await projectView(owner, { workspaceId, projectId, work: true })
  expect(before.due).toBe(2)
  expect(before.openIssues[projectId]).toBe(1)

  // Foreign user cannot snooze items in another workspace.
  await expect(
    projectAction(stranger, workspaceId, {
      action: 'update',
      projectId,
      issueId,
      fields: { snooze: 'indefinite' },
    }),
  ).rejects.toThrow(WorkspaceError)
  await expect(
    projectAction(stranger, workspaceId, {
      action: 'editTodo',
      issueId: todoId,
      fields: { snooze: 'indefinite' },
    }),
  ).rejects.toThrow(WorkspaceError)

  // Rejects past timestamps.
  await expect(
    projectAction(owner, workspaceId, {
      action: 'update',
      projectId,
      issueId,
      fields: { snooze: new Date('2020-01-01T00:00:00Z') },
    }),
  ).rejects.toThrow('future time')

  // Snooze issue indefinitely and todo until a future date.
  const until = new Date('2099-05-01T08:00:00Z')
  await projectAction(owner, workspaceId, {
    action: 'update',
    projectId,
    issueId,
    fields: { snooze: 'indefinite' },
  })
  await projectAction(owner, workspaceId, {
    action: 'editTodo',
    issueId: todoId,
    fields: { snooze: until },
  })

  const snoozedView = await projectView(owner, {
    workspaceId,
    projectId,
    issueId,
    work: true,
    todos: true,
  })
  expect(snoozedView.due).toBe(0)
  expect(snoozedView.openIssues[projectId] ?? 0).toBe(0)
  expect(snoozedView.issues[0]).toMatchObject({
    id: issueId,
    snoozedAt: expect.any(Date),
    snoozedUntil: null,
    snoozedBy: ownerId,
  })
  expect(snoozedView.todos[0]).toMatchObject({
    id: todoId,
    snoozedAt: expect.any(Date),
    snoozedUntil: until,
    snoozedBy: ownerId,
  })
  // Activity recorded the snooze.
  expect(snoozedView.detail!.history.at(-1)?.after).toMatchObject({ snooze: 'indefinite' })

  // Undo via expected.snooze works when unchanged and rejects when stale.
  await expect(
    projectAction(owner, workspaceId, {
      action: 'update',
      projectId,
      issueId,
      fields: { snooze: null },
      expected: { snooze: until },
    }),
  ).rejects.toThrow('changed since')
  await projectAction(owner, workspaceId, {
    action: 'update',
    projectId,
    issueId,
    fields: { snooze: null },
    expected: { snooze: 'indefinite' },
  })
  expect((await projectView(owner, { workspaceId, projectId })).issues[0].snoozedAt).toBeNull()

  // Bulk snooze both items atomically.
  await projectBatch(owner, workspaceId, [
    { action: 'update', projectId, issueId, fields: { snooze: 'indefinite' } },
    { action: 'editTodo', issueId: todoId, fields: { snooze: 'indefinite' } },
  ])
  expect((await projectView(owner, { workspaceId, projectId })).openIssues[projectId] ?? 0).toBe(0)

  // Closing a snoozed issue or completing a snoozed todo clears snooze, and closed items cannot be snoozed.
  await projectAction(owner, workspaceId, {
    action: 'update',
    projectId,
    issueId,
    fields: { statusId: doneStatus },
  })
  await projectAction(owner, workspaceId, {
    action: 'editTodo',
    issueId: todoId,
    fields: { done: true },
  })
  const closedView = await projectView(owner, { workspaceId, projectId, todos: true })
  expect(closedView.issues[0].snoozedAt).toBeNull()
  expect(closedView.todos[0].snoozedAt).toBeNull()
  await expect(
    projectAction(owner, workspaceId, {
      action: 'update',
      projectId,
      issueId,
      fields: { snooze: 'indefinite' },
    }),
  ).rejects.toThrow('Closed issues cannot be snoozed')
  await expect(
    projectAction(owner, workspaceId, {
      action: 'editTodo',
      issueId: todoId,
      fields: { snooze: 'indefinite' },
    }),
  ).rejects.toThrow('Completed todos cannot be snoozed')
})

test('scheduler suppresses reminders and overdue alerts while snoozed and wakes timed snoozes with notifications', async () => {
  const { owner, workspaceId, projectId, ownerId, memberId } = await setup()
  const wakeAt = new Date('2099-06-10T08:00:00Z')
  const duringSnoozeReminder = '2099-06-09T12:00:00.000Z'
  const afterSnoozeReminder = '2099-06-11T12:00:00.000Z'

  // Owner assigns issue to member with an overdue date and two reminders; owner snoozes it until wakeAt.
  const timedId = await projectAction(owner, workspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Check deployment',
      body: '',
      priority: 'High',
      effort: null,
      assigneeId: memberId,
      labelIds: [],
      dueDate: '2099-06-08',
      snooze: wakeAt,
      reminders: [
        { kind: 'absolute', at: duringSnoozeReminder },
        { kind: 'absolute', at: afterSnoozeReminder },
      ],
    },
  })
  // Indefinitely snoozed overdue issue must stay snoozed and silent forever.
  const indefiniteId = await projectAction(owner, workspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Backburner',
      body: '',
      priority: 'Low',
      effort: null,
      assigneeId: ownerId,
      labelIds: [],
      dueDate: '2099-06-08',
      snooze: 'indefinite',
    },
  })

  const notices = () =>
    owner.db.select().from(notification).where(eq(notification.workspaceId, workspaceId)).all()

  // While snoozed: reminder and overdue alert are both suppressed (only the initial assignment notice exists).
  deliverDue(owner.db, new Date('2099-06-09T13:00:00Z'))
  expect(notices().filter((n) => n.kind !== 'assigned')).toEqual([])

  // At wakeAt: timed snooze clears, notifies both assignee (member) and snoozer (owner),
  // and indefinite snooze remains untouched.
  deliverDue(owner.db, wakeAt)
  deliverDue(owner.db, new Date(wakeAt.getTime() + 60000))
  const afterWake = await projectView(owner, { workspaceId, projectId })
  expect(afterWake.issues.find((i) => i.id === timedId)?.snoozedAt).toBeNull()
  expect(afterWake.issues.find((i) => i.id === indefiniteId)?.snoozedAt).toBeInstanceOf(Date)

  const wakeNotices = notices().filter((n) => n.kind === 'snooze')
  expect(wakeNotices.map((n) => n.userId).sort()).toEqual([memberId, ownerId].sort())
  expect(wakeNotices.every((n) => n.issueId === timedId)).toBe(true)
  // Indefinite issue never triggered overdue.
  expect(notices().filter((n) => n.issueId === indefiniteId)).toEqual([])

  // Post-snooze reminder still fires normally once its time arrives.
  deliverDue(owner.db, new Date(afterSnoozeReminder))
  expect(notices().filter((n) => n.kind === 'reminder')).toMatchObject([
    { issueId: timedId, userId: ownerId },
  ])

  // Snooze wake-up notification in inbox can itself be snoozed via inboxAction.
  const ownerWakeNotice = wakeNotices.find((n) => n.userId === ownerId)!
  await inboxAction(owner, workspaceId, {
    action: 'snooze',
    id: ownerWakeNotice.id,
    choice: 'hour',
  })
  const inbox = await projectView(owner, { workspaceId, inbox: true })
  expect(inbox.entries.find((e) => e.event.id === ownerWakeNotice.id)?.snoozedUntil).toBeInstanceOf(
    Date,
  )
})

test('saved views preserve snoozed filter mode', async () => {
  const { owner, workspaceId, projectId } = await setup()
  const viewId = await changeView(owner, {
    workspaceId,
    projectId,
    action: 'save',
    name: 'Paused work',
    mode: 'list',
    shared: true,
    filters: { status: '', label: '', priority: '', assignee: '', snoozed: 'only' },
  })
  const view = await projectView(owner, { workspaceId, projectId })
  expect(view.views.find((v) => v.id === viewId)?.filters.snoozed).toBe('only')
})
