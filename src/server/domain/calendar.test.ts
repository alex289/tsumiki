import { test, expect } from 'vitest'
import { calendarLink, readCalendar } from './calendar'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, WorkspaceError, workspaceAction } from './workspaces'
import { projectAction, projectView } from './projects'
import { user } from '../db/schema'
test('calendar covers dated open work across memberships and a rotated or revoked link stops working', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('user@example.org')) }
  const other = { ...instance, headers: cookies(await instance.signup('other@example.org')) }
  const foreign = (await accountView(other)).account!.active.id
  const personal = (await accountView(ctx)).account!.active.id
  const dueDate = '2028-03-26'
  const title = 'Read, notes;\n' + '界'.repeat(60)
  await projectAction(ctx, personal, { action: 'todo', fields: { dueDate, title } })
  await projectAction(ctx, personal, {
    action: 'todo',
    fields: { dueDate, title: 'Finished', done: true },
  })
  await projectAction(ctx, personal, { action: 'todo', fields: { title: 'Undated' } })
  await projectAction(other, foreign, { action: 'todo', fields: { title: 'Private', dueDate } })
  await workspaceAction(ctx, { action: 'create', name: 'Shared' })
  const ws = (await accountView(ctx)).account!.active.id
  const projectId = await projectAction(ctx, ws, {
    action: 'project',
    name: 'Web',
    key: 'WEB',
    effortMode: 'points',
  })
  const { statuses } = await projectView(ctx, { workspaceId: ws, projectId })
  for (const { id: statusId, category } of statuses.slice(3))
    await projectAction(ctx, ws, {
      action: 'issue',
      projectId,
      fields: {
        title: category,
        dueAt: new Date('2029-01-03T08:30:00Z'),
        statusId,
        body: '',
        priority: 'None',
        effort: null,
        assigneeId: null,
        labelIds: [],
      },
    })
  await expect(calendarLink(ctx, foreign, 'create')).rejects.toThrow(WorkspaceError)
  const generate = async () =>
    new URL((await calendarLink(ctx, ws, 'create'))!).searchParams.get('token')!
  const token = await generate()
  const ics = readCalendar(ctx.db, token)!
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
  expect(ics).toContain('DTSTART;VALUE=DATE:20280326')
  expect(ics).toContain('DTSTART:20290103T083000Z')
  expect(ics).toContain('WEB-1 In Progress')
  expect(ics).not.toMatch(/Finished|Undated|Private|Cancelled|Done/)
  expect(ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75)).toBe(true)
  expect(ics.replaceAll('\r\n ', '')).toContain('Read\\, notes\\;\\n' + '界'.repeat(60))
  expect(JSON.stringify(ctx.db.select({ hash: user.calendarHash }).from(user).all())).not.toContain(
    token,
  )
  const replacement = await generate()
  expect(readCalendar(ctx.db, token)).toBeNull()
  await calendarLink(ctx, ws, 'revoke')
  expect(readCalendar(ctx.db, replacement)).toBeNull()
})
