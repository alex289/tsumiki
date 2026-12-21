import { expect, test, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, workspaceAction, WorkspaceError } from './workspaces'
import { destinations } from './destinations'
import { inviteSchema } from '../../lib/workspace'
import { destination } from '../db/schema'
import { flushDeliveries } from '../jobs/webhooks'
import { projectAction } from './projects'
import { deliverDue } from '../jobs/reminders'

const url = 'https://discord.com/api/webhooks/1234567890/fake-token'
const create = {
  action: 'create',
  name: 'Updates',
  scope: 'workspace',
  channel: 'discord',
  url,
  events: ['agent'],
} as const
test('only admins manage shared destinations and personal secrets stay private across workspaces', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const owner = { ...instance, headers: cookies(await instance.signup('owner@example.org')) }
  const guest = { ...instance, headers: cookies(await instance.signup('guest@example.org')) }
  await workspaceAction(owner, { action: 'create', name: 'Shared' })
  const workspaceId = (await accountView(owner)).account!.active.id
  const { link } = await workspaceAction(owner, {
    action: 'invite',
    workspaceId,
    email: 'guest@example.org',
    role: 'member',
  })
  const input = { ...create, workspaceId, events: [] }
  await expect(destinations(guest, input)).rejects.toThrow(WorkspaceError)
  await workspaceAction(guest, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  await expect(destinations(guest, input)).rejects.toThrow(WorkspaceError)
  await expect(
    destinations(owner, { ...input, scope: 'project', projectId: 'foreign' }),
  ).rejects.toThrow(WorkspaceError)
  await expect(
    destinations(owner, { ...input, url: 'https://example.org/api/webhooks/1/test' }),
  ).rejects.toThrow(WorkspaceError)
  const [shared] = await destinations(owner, input)
  const [own] = await destinations(guest, { ...input, scope: 'personal' })
  expect(own.id).not.toBe(shared.id)
  expect(JSON.stringify(shared)).not.toContain('fake-token')
  expect(
    instance.db.select().from(destination).where(eq(destination.workspaceId, workspaceId)).get()
      ?.secret,
  ).not.toContain('fake-token')
  const transport = vi.fn(async () => {})
  for (const action of ['update', 'test', 'remove'] as const) {
    await expect(
      destinations(guest, { workspaceId, action, id: shared.id }, transport),
    ).rejects.toThrow(WorkspaceError)
    await expect(
      destinations(owner, { workspaceId, action, id: own.id }, transport),
    ).rejects.toThrow(WorkspaceError)
  }
  expect(transport).not.toHaveBeenCalled()
  await destinations(guest, { action: 'test', workspaceId, id: own.id }, transport)
  expect(transport).toHaveBeenCalledOnce()
  await destinations(guest, { action: 'remove', workspaceId, id: own.id })
  expect(await destinations(guest, { action: 'list', workspaceId })).toEqual([])
})

test('personal reminders deliver immediately, retry failures and never reach shared destinations', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('owner@example.org')) }
  const workspaceId = (await accountView(ctx)).account!.active.id
  await destinations(ctx, { ...create, workspaceId, events: ['agent'] })
  await destinations(ctx, { ...create, workspaceId, events: [], scope: 'personal' })
  const now = new Date()
  await projectAction(ctx, workspaceId, {
    action: 'todo',
    fields: { title: 'Private', reminders: [{ kind: 'absolute', at: now.toISOString() }] },
  })
  deliverDue(ctx.db, now)
  const transport = vi.fn(async () => {}).mockRejectedValueOnce(Error('failed'))
  await flushDeliveries(ctx.db, ctx.env, now, transport)
  expect(transport).toHaveBeenCalledOnce()
  await flushDeliveries(ctx.db, ctx.env, new Date(+now + 60000), transport)
  await flushDeliveries(ctx.db, ctx.env, new Date(+now + 300000), transport)
  expect(transport).toHaveBeenCalledTimes(2)
  expect(transport).toHaveBeenLastCalledWith(
    expect.any(URL),
    expect.objectContaining({
      embeds: [expect.objectContaining({ title: 'Private', description: 'Reminder' })],
    }),
  )
})
