import { grants } from '../domain/grants'
import { handleMcp } from './handler'
import { apikey } from '../db/schema'
import { test, expect } from 'vitest'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { testInstance, cookies } from '../auth/test-support'
import { accountView, workspaceAction, WorkspaceError } from '../domain/workspaces'
import { projectAction } from '../domain/projects'
import { runTool, type Agent, tools } from '../domain/agents'
import { serveTools } from './server'

async function setup() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('dev@example.org')) }
  const account = (await accountView(ctx)).account!
  const workspaceId = account.active.id
  const create = (key: string) =>
    projectAction(ctx, workspaceId, { action: 'project', name: key, key, effortMode: 'points' })
  const projectId = await create('APP')
  const other = await create('WEB')
  const agent: Agent = {
    workspaceIds: [workspaceId],
    userId: account.id,
    projectId: null,
    scopes: ['read', 'write'],
    origin: { source: 'mcp', clientName: 'Test client' },
  }
  const stranger = { ...instance, headers: cookies(await instance.signup('bob@example.org')) }
  return {
    ctx,
    agent,
    workspaceId,
    projectId,
    other,
    foreign: (await accountView(stranger)).account!.active.id,
  }
}
test('real MCP client discovers and calls all tools over HTTP', async () => {
  const { ctx, agent, projectId } = await setup()
  const client = new Client({ name: 'Test', version: '1.0' })
  const transport = new StreamableHTTPClientTransport(new URL('http://localhost:3000/mcp'), {
    fetch: async (url, init) => serveTools(new Request(url, init), ctx.db, agent),
  })
  await client.connect(transport)
  try {
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(
      Object.keys(tools).sort(),
    )
    const response = await client.callTool({
      name: 'create_issue',
      arguments: { projectId, title: 'Release' },
    })
    expect(response.isError).toBeFalsy()
    expect(runTool(ctx.db, agent, 'get_issue', { issueId: 'APP-1' })).toMatchObject({
      title: 'Release',
    })
  } finally {
    await client.close()
  }
})
test('agents can work on issues, todos, comments and linked docs only inside the grant', async () => {
  const { ctx, agent, workspaceId, projectId, other, foreign } = await setup()
  const run = (name: keyof typeof tools, args: object, identity = agent) =>
    runTool(ctx.db, identity, name, args)
  const limited = { ...agent, projectId }
  const { id: issueId } = run('create_issue', {
    projectId,
    title: 'Release',
    dueDate: '2027-01-02',
    reminders: [{ kind: 'calendar', days: 1, time: '10:00' }],
  }) as { id: string }
  run('create_issue', { projectId: other, title: 'Secret release' })
  const { id: todo } = run('create_issue', { title: 'Buy milk' }) as { id: string }
  run('update_issue', { issueId: todo, done: true })
  const { id: docId } = run('create_doc', { projectId, title: 'Plan', body: '[[APP-1]]' }) as {
    id: string
  }
  run('create_doc', { projectId: other, title: 'Private', body: '[[APP-1]]' })
  run('update_doc', { projectId, docId, body: 'See [[APP-1]]', revision: 1 })
  run('update_issue', { issueId, priority: 'High' })
  run('add_comment', { issueId, body: 'See [[Plan]]' })
  expect(run('get_doc', { projectId, docId })).toMatchObject({
    revision: 2,
    backlinks: [{ kind: 'comment' }],
  })
  expect(run('get_issue', { issueId }, limited)).toMatchObject({
    priority: 'High',
    comments: [{ body: 'See [[Plan]]' }],
    backlinks: [{ title: 'Plan' }],
  })
  expect(run('list_projects', {}, limited)).toMatchObject([{ id: projectId }])
  expect(run('search', { query: 'release' }, limited)).toMatchObject([{ title: 'Release' }])
  expect(run('list_issues', { priority: 'High' }, limited)).toMatchObject([{ id: issueId }])
  expect(run('list_issues', { projectId: null })).toMatchObject([
    { id: todo, completedAt: expect.any(Date) },
  ])
  expect(() => run('get_issue', { issueId: 'WEB-1' }, limited)).toThrow(WorkspaceError)
  expect(() => run('create_issue', { title: 'Forbidden' }, limited)).toThrow(WorkspaceError)
  expect(() =>
    run('update_issue', { issueId, title: 'fail' }, { ...agent, scopes: ['read'] }),
  ).toThrow(WorkspaceError)
  expect(() => run('get_doc', { projectId: other, docId }, limited)).toThrow(WorkspaceError)
  for (const name of Object.keys(tools) as (keyof typeof tools)[])
    expect(() => run(name, {}, { ...agent, workspaceIds: [workspaceId, foreign] })).toThrow(
      WorkspaceError,
    )
})

test('API keys grant independent scoped tools and only their owner can manage them', async () => {
  const { ctx, workspaceId, foreign, projectId, other } = await setup()
  const create = { action: 'create', workspaceId, projectId, name: 'CI', scopes: ['read'] } as const
  for (const action of ['list', 'create', 'revoke'] as const)
    await expect(
      grants(ctx, { ...create, action, scopes: ['read'], id: 'x', workspaceId: foreign }),
    ).rejects.toThrow(WorkspaceError)
  await expect(grants(ctx, { ...create, projectId: 'unknown', scopes: ['read'] })).rejects.toThrow(
    WorkspaceError,
  )
  for (const scope of ['read', 'write'] as const) {
    const { secret, entries } = await grants(ctx, { ...create, scopes: [scope] })
    expect(secret).toMatch(/^tsk_/)
    expect(ctx.db.select().from(apikey).get()?.key).not.toEqual(secret)
    expect((await grants(ctx, { action: 'list', workspaceId })).secret).toBeUndefined()
    const headers = { authorization: 'Bearer ' + secret }
    const url = new URL('http://localhost:3000/mcp')
    const client = new Client({ name: 'CI', version: '1' })
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers },
        fetch: async (url, init) => handleMcp(new Request(url, init), ctx),
      }),
    )
    try {
      const names = (await client.listTools()).tools.map((t) => t.name)
      expect(names.sort()).toEqual(
        Object.entries(tools)
          .filter(([, t]) => t[1] === scope)
          .map(([k]) => k)
          .sort(),
      )
      if (scope === 'write') {
        for (const id of [projectId, other]) {
          const result = await client.callTool({
            name: 'create_issue',
            arguments: { projectId: id, title: 'Build' },
          })
          expect(!!result.isError).toBe(id !== projectId)
        }
      }
      await grants(ctx, { action: 'revoke', workspaceId, id: entries[0].id })
      expect((await handleMcp(new Request(url, { method: 'POST', headers }), ctx)).status).toBe(401)
    } finally {
      await client.close()
    }
  }
})

test('an API key keeps working beyond a handful of calls', async () => {
  const { ctx, workspaceId } = await setup()
  const { secret } = await grants(ctx, {
    action: 'create',
    workspaceId,
    name: 'CI',
    scopes: ['read'],
  })
  for (let id = 0; id < 12; id++) {
    const response = await handleMcp(
      new Request('http://localhost:3000/mcp', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + secret,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list' }),
      }),
      ctx,
    )
    expect(response.status).toBe(200)
  }
})
test('a todo refuses fields it cannot store instead of dropping them', async () => {
  const { ctx, agent } = await setup()
  for (const fields of [{ body: 'Notes' }, { statusId: 'any' }])
    expect(() => runTool(ctx.db, agent, 'create_issue', { title: 'Todo', ...fields })).toThrow(
      'Todos have no body or status',
    )
})

test('agents can snooze, unsnooze and filter issues by snoozed state', async () => {
  const { ctx, agent, projectId } = await setup()
  const until = '2099-08-01T09:00:00.000Z'
  const { id: timed } = runTool(ctx.db, agent, 'create_issue', {
    projectId,
    title: 'Timed snooze',
    snooze: until,
  }) as { id: string }
  const { id: active } = runTool(ctx.db, agent, 'create_issue', {
    projectId,
    title: 'Active issue',
  }) as { id: string }
  expect(runTool(ctx.db, agent, 'list_issues', { projectId, snoozed: true })).toMatchObject([
    { id: timed, snoozedUntil: new Date(until) },
  ])
  expect(runTool(ctx.db, agent, 'list_issues', { projectId, snoozed: false })).toMatchObject([
    { id: active, snoozedAt: null },
  ])
  runTool(ctx.db, agent, 'update_issue', { issueId: active, snooze: 'indefinite' })
  expect(runTool(ctx.db, agent, 'list_issues', { projectId, snoozed: true })).toHaveLength(2)
  runTool(ctx.db, agent, 'update_issue', { issueId: active, snooze: null })
  expect(runTool(ctx.db, agent, 'list_issues', { projectId, snoozed: false })).toMatchObject([
    { id: active, snoozedAt: null },
  ])
})

async function two() {
  const first = await setup()
  const { ctx } = first
  await workspaceAction(ctx, { action: 'create', name: 'Work' })
  const second = (await accountView(ctx)).account!.active.id
  const workProject = await projectAction(ctx, second, {
    action: 'project',
    name: 'Work app',
    key: 'APP',
    effortMode: 'points',
  })
  return { ...first, second, workProject }
}

test('tools cover several workspaces and ask instead of guessing between them', async () => {
  const { ctx, agent, workspaceId, projectId, second, workProject, foreign } = await two()
  const both = { ...agent, workspaceIds: [workspaceId, second] }
  const run = (name: keyof typeof tools, args: object, identity = both) =>
    runTool(ctx.db, identity, name, args)
  expect(run('list_workspaces', {})).toEqual([
    { id: workspaceId, name: 'Personal', personal: true },
    { id: second, name: 'Work', personal: false },
  ])
  run('create_issue', { projectId, title: 'Release app' })
  run('create_issue', { projectId: workProject, title: 'Release work' })
  expect(run('list_projects', { workspaceId: second })).toMatchObject([
    { id: workProject, workspaceId: second },
  ])
  expect(run('list_projects', {})).toHaveLength(3)
  const hits = run('search', { query: 'release' }) as { workspaceId: string }[]
  expect(hits.map((h) => h.workspaceId).sort()).toEqual([workspaceId, second].sort())
  expect(run('search', { query: 'release', workspaceId: second })).toMatchObject([
    { title: 'Release work' },
  ])
  expect(run('search', { query: 'release' }, agent)).toMatchObject([{ title: 'Release app' }])
  expect(run('list_issues', {})).toHaveLength(2)
  expect(run('list_issues', { workspaceId: second })).toMatchObject([{ workspaceId: second }])

  // Both workspaces have an APP-1.
  for (const [name, args] of [
    ['get_issue', {}],
    ['update_issue', { title: 'No' }],
    ['add_comment', { body: 'No' }],
  ] as const)
    expect(() => run(name, { issueId: 'APP-1', ...args })).toThrow(`Work (${second})`)
  run('update_issue', { issueId: 'APP-1', workspaceId: second, title: 'Changed' })
  expect(run('get_issue', { issueId: 'APP-1', workspaceId: second })).toMatchObject({
    title: 'Changed',
  })
  expect(run('get_issue', { issueId: 'APP-1', workspaceId })).toMatchObject({
    title: 'Release app',
  })
  expect(() => run('create_issue', { title: 'Todo' })).toThrow('A todo needs a workspace.')
  run('create_issue', { title: 'Todo', workspaceId: second })
  expect(run('list_issues', { projectId: null })).toMatchObject([{ workspaceId: second }])
  const doc = run('create_doc', { projectId: workProject, title: 'Plan' }) as { id: string }
  expect(run('get_doc', { projectId: workProject, docId: doc.id })).toMatchObject({ title: 'Plan' })

  // A workspace outside the grant stays closed, even for a member.
  for (const id of [second, foreign])
    expect(() => run('list_issues', { workspaceId: id }, agent)).toThrow('Outside workspace scope.')
  for (const [name, args] of [
    ['create_issue', { title: 'No' }],
    ['create_doc', { title: 'No' }],
    ['get_doc', { docId: doc.id }],
  ] as const)
    expect(() => run(name, { projectId: workProject, ...args }, agent)).toThrow(WorkspaceError)
})

test('workspaces of an API key can change later without a new key', async () => {
  const { ctx, workspaceId, projectId, second, workProject, foreign } = await two()
  const call = async (secret: string) => {
    const response = await handleMcp(
      new Request('http://localhost:3000/mcp', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + secret,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'list_workspaces', arguments: {} },
        }),
      }),
      ctx,
    )
    const text = await response.text()
    return { status: response.status, ids: [workspaceId, second].filter((id) => text.includes(id)) }
  }
  const create = {
    action: 'create' as const,
    workspaceId: second,
    name: 'CI',
    scopes: ['read' as const],
  }
  for (const invalid of [
    { workspaceIds: [second, foreign] },
    { workspaceIds: [workspaceId, second], projectId: workProject },
    { workspaceIds: [second], projectId },
  ])
    await expect(grants(ctx, { ...create, ...invalid })).rejects.toThrow(WorkspaceError)
  const { secret, entries } = await grants(ctx, { ...create, projectId: workProject })
  const access = { action: 'access', workspaceId: second, id: entries[0].id } as const
  expect(await call(secret!)).toEqual({ status: 200, ids: [second] })
  for (const invalid of [
    { workspaceIds: [second, foreign] },
    { workspaceIds: [workspaceId, second], projectId: workProject },
  ])
    await expect(grants(ctx, { ...access, ...invalid })).rejects.toThrow(WorkspaceError)
  expect(await call(secret!)).toEqual({ status: 200, ids: [second] })

  const added = await grants(ctx, { ...access, workspaceIds: [workspaceId, second] })
  expect(added.entries).toMatchObject([
    { projectId: null, workspaces: [{ id: workspaceId }, { id: second, name: 'Work' }] },
  ])
  expect(await call(secret!)).toEqual({ status: 200, ids: [workspaceId, second] })

  // The key was created for the workspace that is removed here.
  expect((await grants(ctx, { ...access, workspaceIds: [workspaceId] })).entries).toEqual([])
  expect(await call(secret!)).toEqual({ status: 200, ids: [workspaceId] })
  await expect(grants(ctx, { ...access, workspaceIds: [second] })).rejects.toThrow(WorkspaceError)
  await workspaceAction(ctx, { action: 'switch', workspaceId })
  await grants(ctx, { action: 'revoke', workspaceId, id: access.id })
  expect((await call(secret!)).status).toBe(401)
})
