import { notificationPreferences } from './preferences'
import { expect, test, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, workspaceAction, WorkspaceError } from './workspaces'
import { destinations } from './destinations'
import { inviteSchema } from '../../lib/workspace'
import { signalAccount } from '../../lib/notifications'
import { delivery, destination } from '../db/schema'
import { flushDeliveries, lanes } from '../jobs/webhooks'
import { projectAction, projectView } from './projects'
import { runTool, type Agent } from './agents'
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

test('self-hosted webhooks use an exact host exception, post JSON and refuse redirects', async ({
  onTestFinished,
}) => {
  const { createServer } = await import('node:http')
  const received: unknown[] = []
  const receiver = createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      received.push(JSON.parse(body))
      if (req.url === '/redirect') res.writeHead(302, { Location: '/other' })
      else res.writeHead(204)
      res.end()
    })
  })
  await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve))
  onTestFinished(() => {
    receiver.close()
  })
  const address = receiver.address()
  if (!address || typeof address === 'string') throw Error('Missing port')
  const url = 'http://127.0.0.1:' + address.port
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('test@example.org')) }
  const workspaceId = (await accountView(ctx)).account!.active.id
  const add = { ...create, workspaceId, channel: 'webhook' as const, events: [], url }
  for (const blocked of [
    url,
    'https://127.0.0.1',
    'https://[::1]',
    'https://[::ffff:127.0.0.1]',
    'https://169.254.169.254',
    'https://10.2.3.4',
    'https://user:pass@example.org',
  ]) {
    await expect(destinations(ctx, { ...add, url: blocked })).rejects.toThrow(WorkspaceError)
  }
  expect(received).toHaveLength(0)
  const local = { ...ctx, env: { ...ctx.env, TSUMIKI_WEBHOOK_HOSTS: ['127.0.0.1'] } }
  await expect(destinations(local, { ...add, workspaceId: 'other' })).rejects.toThrow(
    WorkspaceError,
  )
  const [target] = await destinations(local, { ...add, events: ['created'] })
  await expect(destinations(ctx, { action: 'test', workspaceId, id: target.id })).rejects.toThrow(
    WorkspaceError,
  )
  expect(received).toHaveLength(0)
  await projectAction(ctx, workspaceId, { action: 'todo', fields: { title: 'Ship it' } })
  await flushDeliveries(local.db, local.env, new Date(Date.now() + 180000))
  expect(received).toEqual([
    expect.objectContaining({
      title: 'Ship it',
      message: expect.stringContaining('created the todo'),
      url: expect.stringContaining('/todos?todo='),
    }),
  ])
  const entries = await destinations(local, { ...add, url: url + '/redirect' })
  await expect(
    destinations(local, { action: 'test', workspaceId, id: entries[1].id }),
  ).rejects.toThrow('Test delivery failed')
  expect(received).toHaveLength(2)
})

test('Signal destinations send through the gateway and keep numbers private', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const env = { ...instance.env, TSUMIKI_WEBHOOK_HOSTS: ['127.0.0.1'] }
  const ctx = { ...instance, env, headers: cookies(await instance.signup('owner@example.org')) }
  const other = { ...instance, env, headers: cookies(await instance.signup('other@example.org')) }
  const workspaceId = (await accountView(ctx)).account!.active.id
  const foreign = (await accountView(other)).account!.active.id
  const signal = { number: '+12025550100', recipient: 'group.dGVzdA==' }
  const gateway = 'http://127.0.0.1:8080/signal/'
  const add = {
    ...create,
    workspaceId,
    scope: 'personal' as const,
    channel: 'signal' as const,
    events: [],
    url: gateway,
    signal,
  }
  await expect(destinations(other, add)).rejects.toThrow(WorkspaceError)
  await expect(destinations(ctx, { ...add, signal: undefined })).rejects.toThrow(WorkspaceError)
  await expect(destinations(ctx, { ...add, channel: 'discord', url })).rejects.toThrow(
    WorkspaceError,
  )
  await expect(destinations(ctx, { ...add, url: 'http://10.2.3.4' })).rejects.toThrow(
    WorkspaceError,
  )
  const [target] = await destinations(ctx, add)
  expect(target.hint).toBe('127.0.0.1')
  const row = instance.db.select().from(destination).get()
  for (const value of [signal.number, signal.recipient]) {
    expect(JSON.stringify(target)).not.toContain(value)
    expect(JSON.stringify(row)).not.toContain(value)
  }
  const transport = vi.fn(async () => {})
  for (const action of ['test', 'remove'] as const)
    await expect(
      destinations(other, { action, workspaceId: foreign, id: target.id }, transport),
    ).rejects.toThrow(WorkspaceError)
  expect(transport).not.toHaveBeenCalled()

  expect((await notificationPreferences(ctx, workspaceId)).configured).toEqual(['inbox', 'signal'])
  const remind = async (title: string) => {
    const now = new Date()
    await projectAction(ctx, workspaceId, {
      action: 'todo',
      fields: { title, reminders: [{ kind: 'absolute', at: now.toISOString() }] },
    })
    deliverDue(ctx.db, now)
    await flushDeliveries(ctx.db, env, now, transport)
  }
  await remind('Water *plants*')
  expect(transport).toHaveBeenCalledExactlyOnceWith(
    new URL('http://127.0.0.1:8080/signal/v2/send'),
    {
      number: signal.number,
      recipients: [signal.recipient],
      message: expect.stringMatching(/^Water \*plants\*\nReminder\nhttp.*\/todos\?todo=/),
      text_mode: 'normal',
    },
    ['127.0.0.1'],
    30000,
  )
  await notificationPreferences(ctx, workspaceId, { signal: { reminder: false } })
  await remind('Muted')
  expect(transport).toHaveBeenCalledOnce()
})

test('Signal accounts accept international numbers and group IDs only', () => {
  const number = '+1 (202) 555-0100'
  expect(signalAccount.parse({ number, recipient: ' +44 20 7946 0000 ' })).toEqual({
    number: '+12025550100',
    recipient: '+442079460000',
  })
  expect(signalAccount.parse({ number, recipient: 'group.YWJj+/8=' }).recipient).toBe(
    'group.YWJj+/8=',
  )
  for (const recipient of ['', '0202 5550100', '+0123456789', 'someone', 'group.', 'group.a b'])
    expect(signalAccount.safeParse({ number, recipient }).success).toBe(false)
  expect(signalAccount.safeParse({ number: 'group.YWJj', recipient: number }).success).toBe(false)
})

test('channel choices are private and separate from shared event filters', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('owner@example.org')) }
  const other = { ...instance, headers: cookies(await instance.signup('other@example.org')) }
  const workspaceId = (await accountView(ctx)).account!.active.id
  const foreign = (await accountView(other)).account!.active.id
  expect((await notificationPreferences(ctx, workspaceId)).configured).toEqual(['inbox'])
  await expect(notificationPreferences(ctx, foreign)).rejects.toThrow(WorkspaceError)
  await expect(
    notificationPreferences(other, workspaceId, { inbox: { agent: false } }),
  ).rejects.toThrow(WorkspaceError)
  await destinations(ctx, { ...create, workspaceId, scope: 'personal', events: [] })
  await destinations(ctx, { ...create, workspaceId, events: ['agent'] })
  expect(
    (await notificationPreferences(ctx, workspaceId, { inbox: { agent: false } })).configured,
  ).toEqual(['inbox', 'discord'])
  expect((await notificationPreferences(other, foreign)).settings).toEqual({})
  const agent = { source: 'api_key', clientName: 'CI' } as const
  const make = () =>
    projectAction(ctx, workspaceId, { action: 'todo', fields: { title: 'New' } }, agent)
  await make()
  const inbox = () => projectView(ctx, { workspaceId, inbox: true })
  expect((await inbox()).unread).toBe(0)
  const transport = vi.fn(async () => {})
  const flush = () => flushDeliveries(ctx.db, ctx.env, new Date(Date.now() + 180000), transport)
  await flush()
  expect(transport).toHaveBeenCalledTimes(2)
  await notificationPreferences(ctx, workspaceId, {
    inbox: { agent: true },
    discord: { agent: false },
  })
  await make()
  expect((await inbox()).unread).toBe(1)
  await flush()
  expect(transport).toHaveBeenCalledTimes(3)
})

test('muting one event still describes the others from the same change', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const owner = { ...instance, headers: cookies(await instance.signup('owner@example.org')) }
  const guest = { ...instance, headers: cookies(await instance.signup('guest@example.org')) }
  await workspaceAction(owner, { action: 'create', name: 'Shared' })
  const account = (await accountView(owner)).account!
  const workspaceId = account.active.id
  const { link } = await workspaceAction(owner, {
    action: 'invite',
    workspaceId,
    email: 'guest@example.org',
    role: 'member',
  })
  await workspaceAction(guest, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  await destinations(owner, { ...create, workspaceId, scope: 'personal', events: [] })
  await notificationPreferences(owner, workspaceId, {
    inbox: { assigned: false },
    discord: { assigned: false },
  })
  const issueId = await projectAction(owner, workspaceId, {
    action: 'todo',
    fields: { title: 'Ship it' },
  })
  const agent: Agent = {
    userId: (await accountView(guest)).account!.id,
    workspaceIds: [workspaceId],
    projectId: null,
    scopes: ['read', 'write'],
    origin: { source: 'mcp', clientName: 'Client' },
  }
  runTool(owner.db, agent, 'update_issue', { issueId, title: 'Ship', assigneeId: account.id })
  const lines = owner.db
    .select()
    .from(delivery)
    .all()
    .flatMap((d) => d.lines)
  expect(lines.length).toBeGreaterThan(0)
  expect(JSON.stringify(lines)).not.toMatch(/null|undefined/)
  const { entries } = await projectView(owner, { workspaceId, inbox: true })
  expect(entries[0].event.description).toBeTruthy()
})

test('an unreachable destination delays only its own queue', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('owner@example.org')) }
  const other = { ...instance, headers: cookies(await instance.signup('other@example.org')) }
  for (const actor of [ctx, other]) {
    const workspaceId = (await accountView(actor)).account!.active.id
    await destinations(actor, {
      ...create,
      workspaceId,
      events: [],
      scope: 'personal',
      url: actor === ctx ? url + '-slow' : url,
    })
    for (const title of ['First', 'Second'])
      await projectAction(actor, workspaceId, {
        action: 'todo',
        fields: { title, reminders: [{ kind: 'absolute', at: new Date().toISOString() }] },
      })
  }
  const now = new Date()
  deliverDue(ctx.db, now)
  let release = () => {}
  const blocked = new Promise<void>((_, reject) => {
    release = () => reject(Error('timeout'))
  })
  const calls = { slow: 0, fast: 0 }
  const state = lanes()
  const flush = () =>
    flushDeliveries(
      ctx.db,
      ctx.env,
      now,
      async (target) => {
        if (target.pathname.endsWith('-slow')) {
          calls.slow++
          await blocked
        } else calls.fast++
      },
      state,
    )
  const first = flush()
  await vi.waitFor(() => expect(calls).toEqual({ slow: 1, fast: 2 }))
  // A reminder that arrives while the slow host is still busy goes out with the next run.
  const workspaceId = (await accountView(other)).account!.active.id
  await projectAction(other, workspaceId, {
    action: 'todo',
    fields: { title: 'Third', reminders: [{ kind: 'absolute', at: now.toISOString() }] },
  })
  deliverDue(ctx.db, now)
  await flush()
  expect(calls).toEqual({ slow: 1, fast: 3 })
  release()
  await first
  expect(calls.slow).toBe(1)
  expect(ctx.db.select().from(delivery).all()).toHaveLength(2)
})
