import { test, expect } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { anchor, nextDue } from '../../lib/recurrence'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, WorkspaceError, access } from './workspaces'
import { projectAction, projectView } from './projects'
import { runTool, type Agent } from './agents'
import { repeatTodo } from './repeat'
import { activity, reminder, issue } from '../db/schema'

test('monthly anchors survive short months and skip overdue occurrences without drift', () => {
  const due = { dueAt: null, dueDate: '2028-01-31' }
  const rule = anchor(due, 'Europe/Berlin')
  const feb = nextDue(due, 'monthly', rule, new Date('2028-01-31'))
  expect(feb.dueDate).toBe('2028-02-29')
  expect(nextDue(feb, 'monthly', rule, new Date('2028-02-28')).dueDate).toBe('2028-03-31')
  expect(nextDue(due, 'monthly', rule, new Date('2031-02-02')).dueDate).toBe('2031-02-28')
  expect(nextDue(due, 'weekly', rule, new Date('2028-02-15')).dueDate).toBe('2028-02-21')
})
test('daily repeats use the original local time across daylight saving and late completion', () => {
  const due = { dueAt: new Date('2027-03-27T08:30:00Z'), dueDate: null }
  const rule = anchor(due, 'Europe/Berlin')
  expect(nextDue(due, 'daily', rule, new Date('2027-03-27T09:00:00Z')).dueAt).toEqual(
    new Date('2027-03-28T07:30:00Z'),
  )
  expect(nextDue(due, 'daily', rule, new Date('2027-04-04T08:02:00Z')).dueAt).toEqual(
    new Date('2027-04-05T07:30:00Z'),
  )
})

test('completion creates one successor with original metadata, relative reminders and agent attribution', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('user@example.org')) }
  const other = { ...instance, headers: cookies(await instance.signup('other@example.org')) }
  const account = (await accountView(ctx)).account!
  const workspaceId = account.active.id
  const foreign = await access(other, (await accountView(other)).account!.active.id)
  const agent: Agent = {
    workspaceIds: [workspaceId],
    userId: account.id,
    projectId: null,
    scopes: ['read', 'write'],
    origin: { source: 'mcp', clientName: 'Test' },
  }
  const label = await projectAction(ctx, workspaceId, {
    action: 'label',
    projectId: null,
    name: 'Work',
    color: '#112233',
  })
  await expect(
    projectAction(ctx, workspaceId, {
      action: 'todo',
      fields: { title: 'No date', recurrence: 'daily' },
    }),
  ).rejects.toThrow('due date')
  const { id } = runTool(ctx.db, agent, 'create_issue', {
    title: 'Billing',
    dueAt: '2099-01-31T12:00:00Z',
    assigneeId: account.id,
    priority: 'High',
    labelIds: [label],
    recurrence: 'monthly',
    reminders: [
      { kind: 'absolute', at: '2099-01-01T10:00:00Z' },
      { kind: 'before', minutes: 15 },
    ],
  }) as { id: string }
  const set = (done: boolean) => runTool(ctx.db, agent, 'update_issue', { issueId: id, done })
  const view = async () => (await projectView(ctx, { workspaceId, todos: true })).todos
  await expect(
    projectAction(other, workspaceId, { action: 'editTodo', issueId: id, fields: { done: true } }),
  ).rejects.toThrow(WorkspaceError)
  const scope = and(eq(issue.workspaceId, workspaceId), eq(issue.id, id))
  ctx.db.transaction((tx) => {
    tx.update(issue).set({ completedAt: new Date() }).where(scope).run()
    repeatTodo(tx, foreign, id, { source: 'ui' })
    tx.update(issue).set({ completedAt: null }).where(scope).run()
    tx.update(reminder)
      .set({ sentAt: new Date() })
      .where(and(eq(reminder.workspaceId, workspaceId), eq(reminder.issueId, id)))
      .run()
  })
  expect(
    (await projectView(other, { workspaceId: foreign.workspaceId, todos: true })).todos,
  ).toHaveLength(0)
  expect(await view()).toHaveLength(1)
  set(true)
  set(true)
  set(false)
  set(true)
  const list = await view()
  expect(list).toHaveLength(2)
  const next = list.find((item) => !item.completedAt)!
  expect(next).toMatchObject({
    title: 'Billing',
    recurrence: 'monthly',
    dueAt: new Date('2099-02-28T12:00:00Z'),
    assigneeId: account.id,
    priority: 'High',
    labels: [{ id: label }],
    reminders: [{ kind: 'before', minutes: 15 }],
  })
  const events = ctx.db.select().from(activity).where(eq(activity.workspaceId, workspaceId)).all()
  expect(events.find((e) => e.issueId === next.id)).toMatchObject({
    source: 'mcp',
    clientName: 'Test',
  })
  await projectAction(ctx, workspaceId, {
    action: 'editTodo',
    issueId: next.id,
    fields: { done: true, recurrence: null },
  })
  expect(await view()).toHaveLength(2)
})
