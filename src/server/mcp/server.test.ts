import { grants } from '../domain/grants'
import { handleMcp } from './handler'
import { apikey } from '../db/schema'
import { test, expect } from 'vitest'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { testInstance, cookies } from '../auth/test-support'
import { accountView, WorkspaceError } from '../domain/workspaces'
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
    workspaceId,
    userId: account.id,
    projectId: null,
    scopes: ['read', 'write'],
    origin: { source: 'mcp', clientName: 'Test client' },
  }
  const stranger = { ...instance, headers: cookies(await instance.signup('bob@example.org')) }
  return { ctx, agent, projectId, other, foreign: (await accountView(stranger)).account!.active.id }
}
test('real MCP client discovers and calls the ten tools over HTTP', async () => {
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
  const { ctx, agent, projectId, other, foreign } = await setup()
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
    expect(() => run(name, {}, { ...agent, workspaceId: foreign })).toThrow(WorkspaceError)
})

test('API keys grant independent scoped tools and only their owner can manage them', async () => {
  const {
    ctx,
    agent: { workspaceId },
    foreign,
    projectId,
    other,
  } = await setup()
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
  const { ctx, agent } = await setup()
  const { secret } = await grants(ctx, {
    action: 'create',
    workspaceId: agent.workspaceId,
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
