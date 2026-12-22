import { inboxAction } from './inbox'
import { deliverDue } from '../jobs/reminders'
import { notification } from '../db/schema'
import { and, eq } from 'drizzle-orm'
import { reminder } from '../db/schema'
import { workspaceAction } from './workspaces'
import { expect, test } from 'vitest'
import { testInstance, cookies } from '../auth/test-support'
import { accountView, WorkspaceError } from './workspaces'
import { projectAction, projectView } from './projects'
import type { Command } from '../../lib/project'

async function setup() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  async function person(name: string) {
    const ctx = { ...instance, headers: cookies(await instance.signup(name + '@example.org')) }
    const account = (await accountView(ctx)).account!
    const workspaceId = account.active.id
    const run = (command: Command) => projectAction(ctx, workspaceId, command)
    const view = () => projectView(ctx, { workspaceId, todos: true })
    return { ctx, account, workspaceId, run, view }
  }
  return { a: await person('alice'), b: await person('bob') }
}
const todo = { action: 'todo', fields: { title: 'Check backup' } } as const

test('todos are projectless workspace issues, can be completed and reopened, and reject foreign references', async () => {
  const { a, b } = await setup()
  const labelId = await a.run({ action: 'label', projectId: null, name: 'ops', color: '#abcdef' })
  const issueId = await a.run({
    action: 'todo',
    fields: { ...todo.fields, assigneeId: a.account.id, labelIds: [labelId] },
  })
  expect((await a.view()).todos).toMatchObject([
    {
      id: issueId,
      projectId: null,
      statusId: null,
      key: null,
      completedAt: null,
      labels: [{ name: 'ops' }],
    },
  ])
  expect((await b.view()).todos).toEqual([])
  const edit = { action: 'editTodo', issueId, fields: { done: true } } as const
  await expect(b.run(edit)).rejects.toThrow(WorkspaceError)
  await expect(projectAction(b.ctx, a.workspaceId, todo)).rejects.toThrow(WorkspaceError)
  await expect(a.run({ ...edit, fields: { assigneeId: b.account.id } })).rejects.toThrow(
    WorkspaceError,
  )
  await expect(
    b.run({ action: 'todo', fields: { ...todo.fields, labelIds: [labelId] } }),
  ).rejects.toThrow(WorkspaceError)
  await a.run(edit)
  expect((await a.view()).todos[0].completedAt).toBeInstanceOf(Date)
  await a.run({ ...edit, fields: { done: false, title: 'Review backup' } })
  expect((await a.view()).todos[0]).toMatchObject({ title: 'Review backup', completedAt: null })
})
test('moving an existing todo assigns one sequential key and the first Todo status atomically', async () => {
  const { a, b } = await setup()
  const projectId = await a.run({
    action: 'project',
    name: 'Tools',
    key: 'TO',
    effortMode: 'points',
  })
  const first = (await a.view()).statuses.find((s) => s.category === 'Todo')!
  await a.run({ action: 'status', category: 'Todo', name: 'Later', color: '#abcdef', projectId })
  const issueId = await a.run({ ...todo, fields: { ...todo.fields, effort: 'L' } })
  const move = { action: 'moveTodo', issueId, projectId } as const
  await expect(b.run(move)).rejects.toThrow(WorkspaceError)
  await expect(a.run({ ...move, issueId: await b.run(todo) })).rejects.toThrow(WorkspaceError)
  await expect(a.run(move)).rejects.toThrow('effort')
  await a.run({ action: 'editTodo', issueId, fields: { effort: '5' } })
  expect(await a.run(move)).toBe(issueId)
  await expect(a.run(move)).rejects.toThrow('Todo not found')
  await a.run({ ...move, issueId: await a.run(todo) })
  const view = await a.view()
  expect(view.todos).toEqual([])
  expect(view.issues).toMatchObject([
    { id: issueId, key: 'TO-1', statusId: first.id, effort: '5' },
    { key: 'TO-2', statusId: first.id },
  ])
})
test('private defaults start off, and only relative reminders move with deadlines or profile zones', async () => {
  const { a, b } = await setup()
  const dueAt = new Date('2099-04-04T13:00Z')
  const issueId = await a.run({ ...todo, fields: { ...todo.fields, dueAt } })
  const get = () =>
    a.ctx.db
      .select()
      .from(reminder)
      .where(and(eq(reminder.workspaceId, a.workspaceId), eq(reminder.issueId, issueId)))
      .orderBy(reminder.fireAt)
      .all()
      .map((row) => row.fireAt.toISOString())
  expect(get()).toEqual([])
  await workspaceAction(a.ctx, { action: 'defaults', timedMinutes: 30, allDayTime: '09:00' })
  const edit = { action: 'editTodo', issueId } as const
  const reminders = [
    { kind: 'absolute' as const, at: '2099-04-01T10:00:00.000Z' },
    { kind: 'before' as const, minutes: 60 },
    { kind: 'calendar' as const, days: 1, time: '18:00' },
  ]
  await expect(b.run({ ...edit, fields: { reminders } })).rejects.toThrow(WorkspaceError)
  await a.run({ ...edit, fields: { reminders } })
  expect(get()).toEqual([reminders[0].at, '2099-04-03T18:00:00.000Z', '2099-04-04T12:00:00.000Z'])
  await workspaceAction(a.ctx, { action: 'profile', name: 'Alice', timeZone: 'Asia/Tokyo' })
  expect(get()[1]).toBe('2099-04-03T09:00:00.000Z')
  await a.run({ ...edit, fields: { dueAt: new Date('2099-04-05T13:00Z') } })
  expect(get()).toEqual([reminders[0].at, '2099-04-04T09:00:00.000Z', '2099-04-05T12:00:00.000Z'])
  const next = await a.run({ ...todo, fields: { title: 'Next', dueAt } })
  expect((await a.view()).todos.find((t) => t.id === next)?.reminders).toEqual([
    { kind: 'before', minutes: 30 },
  ])
  const allDay = await a.run({ ...todo, fields: { title: 'All day', dueDate: '2099-03-01' } })
  expect((await a.view()).todos.find((t) => t.id === allDay)?.reminders).toEqual([
    { kind: 'calendar', days: 0, time: '09:00' },
  ])
  expect((await b.view()).todos).toEqual([])
})
test('a late scheduler run delivers once, skips finished items and respects the assignee calendar', async () => {
  const { a, b } = await setup()
  await workspaceAction(a.ctx, { action: 'profile', name: 'A', timeZone: 'America/New_York' })
  const at = '2099-03-05T00:02:00.000Z'
  const fields = {
    title: 'Review',
    assigneeId: a.account.id,
    dueDate: '2099-03-04',
    reminders: [{ kind: 'absolute' as const, at }],
  }
  const issueId = await a.run({ action: 'todo', fields })
  await a.run({ action: 'todo', fields: { ...fields, done: true } })
  const feed = (w: string) =>
    a.ctx.db.select().from(notification).where(eq(notification.workspaceId, w)).all()
  deliverDue(a.ctx.db, new Date('2099-03-05T00:01Z'))
  expect(feed(a.workspaceId)).toHaveLength(0)
  deliverDue(a.ctx.db, new Date('2099-03-05T04:59Z'))
  expect(feed(a.workspaceId)).toMatchObject([{ issueId, userId: a.account.id, kind: 'reminder' }])
  deliverDue(a.ctx.db, new Date('2099-03-05T05:00Z'))
  deliverDue(a.ctx.db, new Date('2099-03-05T05:02Z'))
  expect(
    feed(a.workspaceId)
      .map((n) => n.kind)
      .sort(),
  ).toEqual(['overdue', 'reminder'])
  expect(feed(b.workspaceId)).toEqual([])
})

test('snoozing is private, marks read and schedules just one new notification', async () => {
  const { a, b } = await setup()
  await a.run({
    action: 'todo',
    fields: { title: 'Snooze me', reminders: [{ kind: 'absolute', at: '2025-01-01T10:00:00Z' }] },
  })
  const inbox = () => projectView(a.ctx, { workspaceId: a.workspaceId, inbox: true })
  deliverDue(a.ctx.db)
  const first = (await inbox()).entries[0].event
  const snooze = { action: 'snooze', id: first.id, choice: 'hour' } as const
  await expect(inboxAction(b.ctx, b.workspaceId, snooze)).rejects.toThrow(WorkspaceError)
  await inboxAction(a.ctx, a.workspaceId, snooze)
  await inboxAction(a.ctx, a.workspaceId, snooze)
  const result = await inbox()
  expect(result.unread).toBe(0)
  const fire = result.entries[0].snoozedUntil!
  deliverDue(a.ctx.db, new Date(fire.getTime() - 1))
  expect((await inbox()).entries).toHaveLength(1)
  deliverDue(a.ctx.db, fire)
  expect((await inbox()).entries).toHaveLength(2)
  expect((await inbox()).unread).toBe(1)
})

test('postponing a deadline sends its reminder again and removed rules do not return', async () => {
  const { a } = await setup()
  const now = Date.now()
  const rows = () =>
    a.ctx.db.select().from(reminder).where(eq(reminder.workspaceId, a.workspaceId)).all()
  const sent = async () =>
    (await projectView(a.ctx, { workspaceId: a.workspaceId, inbox: true })).entries.length
  const issueId = await a.run({
    action: 'todo',
    fields: {
      title: 'Report',
      dueAt: new Date(now + 600000),
      recurrence: 'daily',
      reminders: [{ kind: 'before', minutes: 30 }],
    },
  })
  const edit = { action: 'editTodo', issueId } as const
  deliverDue(a.ctx.db, new Date(now))
  expect(await sent()).toBe(1)
  await a.run({ ...edit, fields: { dueAt: new Date(now + 86400000) } })
  expect(rows()).toMatchObject([{ sentAt: null, fireAt: new Date(now + 86400000 - 1800000) }])
  deliverDue(a.ctx.db, new Date(now + 86400000 - 1800000))
  expect(await sent()).toBe(2)
  const [delivered] = rows()
  const rules = (await a.view()).todos[0].reminders
  expect(rules).toEqual([{ kind: 'before', minutes: 30 }])
  await a.run({ ...edit, fields: { reminders: [...rules, { kind: 'before', minutes: 5 }] } })
  expect(rows()).toHaveLength(2)
  expect(rows()).toContainEqual(delivered)
  await a.run({ ...edit, fields: { reminders: [] } })
  await a.run({ ...edit, fields: { done: true } })
  expect((await a.view()).todos).toHaveLength(2)
  expect(rows()).toEqual([])
})
