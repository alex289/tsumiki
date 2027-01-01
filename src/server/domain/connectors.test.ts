import { runTool, type Agent } from './agents'
import { docAction } from './docs'
import { createHmac } from 'node:crypto'
import { expect, test, vi, afterEach } from 'vitest'
import { eq } from 'drizzle-orm'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, WorkspaceError, workspaceAction } from './workspaces'
import { inviteSchema } from '../../lib/workspace'
import { azureMappings, githubMapping } from '../../lib/connectors'
import { projectAction, projectView } from './projects'
import { connectors } from './connectors'
import { syncConnector } from './sync'
import { pollConnectors } from '../jobs/connectors'
import { githubHook } from '../connectors/hook'
import { activity, connector, externalReference, reminder, wikiLink } from '../db/schema'

afterEach(() => vi.unstubAllGlobals())
const sample = {
  id: 1001,
  number: 8,
  state: 'open',
  title: 'Example',
  body: 'Body',
  labels: [{ name: 'feature', color: 'aa22bb' }],
}
async function setup() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('owner@example.org')) }
  const guest = { ...instance, headers: cookies(await instance.signup('member@example.org')) }
  const other = (await accountView(guest)).account!.active.id
  await workspaceAction(ctx, { action: 'create', name: 'Shared' })
  const workspaceId = (await accountView(ctx)).account!.active.id
  const projectId = await projectAction(ctx, workspaceId, {
    action: 'project',
    name: 'Website',
    key: 'WEB',
    effortMode: 'points',
  })
  const add = {
    action: 'connect',
    workspaceId,
    provider: 'github',
    projectId,
    remote: 'org/repo',
    token: 'example-pat',
    intervalMinutes: 5,
    mapping: githubMapping,
    webhook: true,
  } as const
  const remote = {
    items: [{ ...sample }, { ...sample, id: 1002, number: 9, state: 'closed' }],
    failed: false,
  }
  const fetch = vi.fn(async (url: URL) =>
    url.pathname.endsWith('/issues')
      ? remote.failed
        ? new Response('private error', { status: 403 })
        : Response.json(remote.items)
      : Response.json({ id: 42, full_name: 'org/repo' }),
  )
  vi.stubGlobal('fetch', fetch)
  const {
    entries: [entry],
    webhookKey,
  } = await connectors(ctx, add)
  expect(entry.lastError).toBeNull()
  const sync = () => connectors(ctx, { workspaceId, action: 'sync', id: entry.id })
  const view = (issueId?: string) => projectView(ctx, { workspaceId, projectId, issueId })
  return {
    ctx,
    guest,
    workspaceId,
    other,
    projectId,
    entry,
    webhookKey,
    add,
    remote,
    fetch,
    sync,
    view,
  }
}
test('first import skips closed issues, a scheduled poll closes the same issue and retries do not duplicate history', async () => {
  const { ctx, workspaceId, entry, remote, view, fetch, sync, webhookKey } = await setup()
  const { issues, statuses } = await view()
  expect(issues).toHaveLength(1)
  const id = issues[0].id
  const category = (statusId: string | null) => statuses.find((s) => s.id === statusId)?.category
  expect(category(issues[0].statusId)).toBe('Todo')
  remote.items[0].state = 'closed'
  fetch.mockClear()
  await pollConnectors(ctx.db, ctx.env, new Date(+entry.lastSyncAt! + 299999))
  expect(fetch).not.toHaveBeenCalled()
  await pollConnectors(ctx.db, ctx.env, new Date(+entry.lastSyncAt! + 300000))
  await sync()
  const after = await view(id)
  expect(after.issues).toHaveLength(1)
  expect(after.issues[0].id).toBe(id)
  expect(category(after.issues[0].statusId)).toBe('Done')
  expect(after.detail?.history).toHaveLength(2)
  expect(after.detail?.history[0]).toMatchObject({ source: 'connector', clientName: 'GitHub' })
  expect(JSON.stringify(entry)).not.toContain('example-pat')
  const stored = ctx.db
    .select()
    .from(connector)
    .where(eq(connector.workspaceId, workspaceId))
    .get()!
  expect(stored.token).not.toContain('example-pat')
  expect(stored.webhookSecret).not.toBe(webhookKey)
})
test('a changed GitHub status moves the issue, without one the open and closed mapping applies', async () => {
  const { remote, sync, view } = await setup()
  const [item] = remote.items as Array<(typeof remote.items)[number] & { status?: object }>
  const column = async () => {
    await sync()
    const { issues, statuses } = await view()
    return statuses.find((s) => s.id === issues[0].statusId)?.name
  }
  expect(await column()).toBe('Todo')
  item.status = { id: 4, name: 'In progress', category: 'started' }
  expect(await column()).toBe('In Progress')
  item.status = { id: 8, name: 'In review', category: 'started' }
  expect(await column()).toBe('Review')
  delete item.status
  expect(await column()).toBe('Todo')
})
test('failed reads keep imported data, missing and reconnected items retain their identity and local work', async () => {
  const { ctx, workspaceId, projectId, remote, sync, entry, view, add } = await setup()
  const id = (await view()).issues[0].id
  await projectAction(ctx, workspaceId, {
    action: 'update',
    issueId: id,
    projectId,
    fields: { priority: 'High', effort: '3' },
  })
  remote.failed = true
  const failed = await sync()
  expect(failed.entries[0].lastError).toContain('Access denied')
  expect(JSON.stringify(failed)).not.toContain('private error')
  remote.failed = false
  remote.items = []
  await sync()
  const row = () =>
    ctx.db
      .select()
      .from(externalReference)
      .where(eq(externalReference.workspaceId, workspaceId))
      .get()
  expect(row()?.missing).toBe(true)
  await connectors(ctx, { workspaceId, action: 'disconnect', id: entry.id })
  expect(
    ctx.db.select().from(connector).where(eq(connector.workspaceId, workspaceId)).get(),
  ).toMatchObject({ token: null, webhookSecret: null })
  remote.items = [{ ...sample, title: 'Restored' }]
  const result = await connectors(ctx, add)
  expect(result.entries).toHaveLength(1)
  expect(row()?.missing).toBe(false)
  expect((await view()).issues).toMatchObject([
    { id, priority: 'High', effort: '3', title: 'Restored' },
  ])
})
test('members and foreign workspaces cannot access connector controls or trigger sync', async () => {
  const { ctx, guest, workspaceId, other, add, entry, fetch } = await setup()
  fetch.mockClear()
  await expect(connectors(guest, add)).rejects.toThrow(WorkspaceError)
  await syncConnector(ctx.db, ctx.env, other, entry.id, new Date(), true)
  const { link } = await workspaceAction(ctx, {
    action: 'invite',
    workspaceId,
    email: 'member@example.org',
    role: 'member',
  })
  await workspaceAction(guest, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  for (const action of ['list', 'sync', 'disconnect'] as const)
    await expect(connectors(guest, { workspaceId, action, id: entry.id })).rejects.toThrow(
      WorkspaceError,
    )
  await expect(connectors(ctx, { ...add, projectId: 'foreign' })).rejects.toThrow(WorkspaceError)
  expect(fetch).not.toHaveBeenCalled()
})
test('only signed events for the bound repository can accelerate the next poll', async () => {
  const { entry, webhookKey, ctx, other, fetch, view, remote } = await setup()
  fetch.mockClear()
  const hook = (key: string, repo: number, workspaceId?: string) => {
    const url = new URL(entry.webhookUrl!)
    if (workspaceId) url.searchParams.set('workspaceId', workspaceId)
    const body = JSON.stringify({ repository: { id: repo }, issue: { title: 'Untrusted' } })
    const signature = 'sha256=' + createHmac('sha256', key).update(body).digest('hex')
    return githubHook(
      new Request(url, {
        method: 'POST',
        headers: { 'x-hub-signature-256': signature, 'x-github-event': 'issues' },
        body,
      }),
      ctx.db,
      ctx.env,
    )
  }
  expect((await hook('wrong', 42)).status).toBe(401)
  expect((await hook(webhookKey!, 42, other)).status).toBe(401)
  expect((await hook(webhookKey!, 43)).status).toBe(403)
  await pollConnectors(ctx.db, ctx.env)
  expect(fetch).not.toHaveBeenCalled()
  remote.items[0].title = 'From API'
  expect((await hook(webhookKey!, 42)).status).toBe(202)
  await pollConnectors(ctx.db, ctx.env)
  expect((await view()).issues[0].title).toBe('From API')
})
test('source fields resist edits from the UI, board, MCP and automatic doc renames', async () => {
  const { ctx, workspaceId, projectId, view, remote, sync } = await setup()
  const {
    issues: [item],
    statuses,
  } = await view()
  const issueId = item.id
  const agent: Agent = {
    workspaceIds: [workspaceId],
    projectId,
    userId: (await accountView(ctx)).account!.id,
    scopes: ['read', 'write'],
    origin: { source: 'mcp', clientName: 'agent' },
  }
  const update = { action: 'update', issueId, projectId } as const
  for (const fields of [{ title: 'changed' }, { body: 'changed' }, { statusId: statuses[2].id }]) {
    await expect(projectAction(ctx, workspaceId, { ...update, fields })).rejects.toThrow(
      'read-only',
    )
    expect(() => runTool(ctx.db, agent, 'update_issue', { issueId, ...fields })).toThrow(
      'read-only',
    )
  }
  const doc = await docAction(ctx, {
    workspaceId,
    projectId,
    command: { action: 'create', kind: 'doc', parentId: null, title: 'Design' },
  })
  const id = await projectAction(ctx, workspaceId, {
    action: 'label',
    projectId,
    name: 'feature',
    color: '#abcdef',
  })
  await projectAction(ctx, workspaceId, { ...update, fields: { labelIds: [id], effort: '5' } })
  runTool(ctx.db, agent, 'add_comment', { issueId, body: 'See [[Design]]' })
  remote.items[0].body = '[[Design]]'
  await sync()
  await docAction(ctx, {
    workspaceId,
    projectId,
    command: { ...doc, action: 'organize', title: 'Specs', parentId: null },
  })
  const after = await view(issueId)
  expect(after.detail?.comments[0].body).toBe('See [[Specs]]')
  expect(after.issues[0]).toMatchObject({
    body: '[[Design]]',
    labelIds: [id],
    effort: '5',
    external: { labels: [{ name: 'feature', color: '#aa22bb' }] },
  })
})

test('Azure processes map work item states and allow custom mappings without losing local changes', async () => {
  const { ctx, workspaceId, view, add } = await setup()
  let state = 'Committed'
  const fields = { 'System.Title': 'Build', 'System.TeamProject': 'repo' }
  vi.stubGlobal('fetch', async (url: URL) => {
    if (url.pathname.endsWith('/wiql')) return Response.json({ workItems: [{ id: 5 }, { id: 6 }] })
    if (url.pathname.endsWith('/workitemsbatch'))
      return Response.json({
        value: [
          { id: 5, fields: { ...fields, 'System.State': state } },
          { id: 6, fields: { ...fields, 'System.State': 'Done' } },
        ],
      })
    return Response.json({ name: 'repo', id: '8847d451-4ed8-4430-b031-6cb3a02c27a2' })
  })
  const settings = { webhook: false, process: 'Scrum', mapping: azureMappings.Scrum } as const
  const result = await connectors(ctx, { ...add, ...settings, provider: 'azure' })
  const id = result.changedId!
  const current = async () => {
    const { issues, statuses } = await view()
    const azure = issues.filter((item) => item.external?.provider === 'azure')
    expect(azure).toHaveLength(1)
    return statuses.find((s) => s.id === azure[0].statusId)?.category
  }
  expect(await current()).toBe('In Progress')
  state = 'Verified'
  const sync = await connectors(ctx, { action: 'sync', workspaceId, id })
  expect(sync.entries.find((e) => e.id === id)?.lastError).toContain('Map all')
  expect(await current()).toBe('In Progress')
  await connectors(ctx, {
    action: 'edit',
    workspaceId,
    id,
    ...settings,
    intervalMinutes: 5,
    mapping: { ...settings.mapping, Verified: 'Done' },
  })
  expect(await current()).toBe('Done')
})

const me = 'owner@example.org'
const colleague = 'colleague@example.org'
// A connector for own work items only. The source has one of them and one of a colleague.
async function setupMine() {
  const base = await setup()
  const { ctx, workspaceId, projectId, add, view } = base
  const assigned: Record<number, string> = { 21: me, 22: colleague }
  const fetch = vi.fn(async (url: URL, init: { body: string }) => {
    if (url.pathname.endsWith('/wiql')) {
      const { query } = JSON.parse(init.body)
      const known = /IN \(([^)]*)\)/.exec(query)?.[1].split(', ')
      const ids = Object.keys(assigned).filter((id) =>
        query.includes('@Me') ? assigned[Number(id)] === me : !known || known.includes(id),
      )
      return Response.json({ workItems: ids.map((id) => ({ id: Number(id) })) })
    }
    if (url.pathname.endsWith('/workitemsbatch'))
      return Response.json({
        value: JSON.parse(init.body).ids.map((id: number) => ({
          id,
          fields: {
            'System.Title': 'Item ' + id,
            'System.TeamProject': 'repo',
            'System.State': 'Active',
            'System.Description': '[[Design]]',
            'System.AssignedTo': { displayName: assigned[id], uniqueName: assigned[id] },
          },
          multilineFieldsFormat: { 'System.Description': 'Markdown' },
        })),
      })
    return Response.json({ name: 'repo', id: '8847d451-4ed8-4430-b031-6cb3a02c27a2' })
  })
  vi.stubGlobal('fetch', fetch)
  const settings = {
    webhook: false,
    process: 'Agile',
    mapping: azureMappings.Agile,
    intervalMinutes: 5,
  } as const
  const result = await connectors(ctx, {
    ...add,
    ...settings,
    provider: 'azure',
    assignedToMe: true,
  })
  const id = result.changedId!
  expect(result.entries.find((row) => row.id === id)).toMatchObject({
    assignedToMe: true,
    lastError: null,
  })
  const azure = async () =>
    (await view()).issues
      .filter((item) => item.external?.provider === 'azure')
      .sort((a, b) => a.external!.number - b.external!.number)
  const issueId = (await azure())[0].id
  return {
    ...base,
    assigned,
    fetch,
    azure,
    issueId,
    edit: { ...settings, action: 'edit', workspaceId, id } as const,
    remove: { action: 'deleteIssue', projectId, issueId } as const,
    sync: () => connectors(ctx, { action: 'sync', workspaceId, id }),
  }
}

test('only my work items limits the import while imported issues follow a new assignee', async () => {
  const { ctx, guest, entry, assigned, azure, edit, sync } = await setupMine()
  const owner = (await accountView(ctx)).account!.id
  expect(await azure()).toMatchObject([
    { title: 'Item 21', assigneeId: owner, external: { handedOver: false } },
  ])
  assigned[21] = colleague
  await sync()
  expect(await azure()).toMatchObject([
    {
      title: 'Item 21',
      assigneeId: null,
      external: { missing: false, handedOver: true, assignees: [colleague] },
    },
  ])
  await expect(connectors(guest, { ...edit, assignedToMe: false })).rejects.toThrow(WorkspaceError)
  // Leaving the option out keeps it.
  await connectors(ctx, edit)
  expect(await azure()).toHaveLength(1)
  await connectors(ctx, { ...edit, assignedToMe: false })
  expect(await azure()).toMatchObject([
    { external: { handedOver: false } },
    { external: { handedOver: false } },
  ])
  await expect(
    connectors(ctx, { ...edit, id: entry.id, mapping: githubMapping, assignedToMe: true }),
  ).rejects.toThrow('available for Azure DevOps')
})

test('an issue that someone else took over can be deleted and returns when it is assigned back', async () => {
  const { ctx, workspaceId, projectId, assigned, azure, issueId, remove, sync } = await setupMine()
  await expect(projectAction(ctx, workspaceId, remove)).rejects.toThrow('took over')
  assigned[21] = colleague
  await sync()
  const body = 'See [[Design]]'
  await projectAction(ctx, workspaceId, { action: 'comment', projectId, issueId, body })
  expect(ctx.db.select().from(wikiLink).all()).toHaveLength(2)
  await projectAction(ctx, workspaceId, remove)
  expect(ctx.db.select().from(wikiLink).all()).toEqual([])
  const log = ctx.db.select().from(activity).where(eq(activity.action, 'deleteIssue')).all()
  expect(log).toMatchObject([
    { workspaceId, issueId: null, entityId: issueId, source: 'ui', before: { title: 'Item 21' } },
  ])
  await sync()
  expect(await azure()).toEqual([])
  assigned[21] = me
  await sync()
  expect(await azure()).toMatchObject([{ title: 'Item 21', external: { handedOver: false } }])
})

test('an issue deleted during a sync is not imported again by that sync', async () => {
  const { ctx, workspaceId, assigned, fetch, azure, remove, sync } = await setupMine()
  assigned[21] = colleague
  await sync()
  const respond = fetch.getMockImplementation()!
  let release!: () => void
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  let loading = false
  fetch.mockImplementation(async (url, init) => {
    if (url.pathname.endsWith('/workitemsbatch')) {
      loading = true
      await waiting
    }
    return respond(url, init)
  })
  const pending = sync()
  await vi.waitFor(() => expect(loading).toBe(true))
  await projectAction(ctx, workspaceId, remove)
  release()
  expect((await pending).entries.every((row) => !row.lastError)).toBe(true)
  expect(await azure()).toEqual([])
})

test('only managers of the workspace can delete an issue that someone else took over', async () => {
  const { ctx, guest, workspaceId, other, assigned, azure, remove, sync } = await setupMine()
  assigned[21] = colleague
  await sync()
  await expect(projectAction(guest, workspaceId, remove)).rejects.toThrow(WorkspaceError)
  // The guest owns the other workspace, but the issue is not part of it.
  await expect(projectAction(guest, other, remove)).rejects.toThrow('took over')
  const { link } = await workspaceAction(ctx, {
    action: 'invite',
    workspaceId,
    email: 'member@example.org',
    role: 'member',
  })
  await workspaceAction(guest, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  await expect(projectAction(guest, workspaceId, remove)).rejects.toThrow('owners and admins')
  expect(await azure()).toHaveLength(1)
})

test('assignments stay workspace scoped and source values cannot be overwritten by local edits', async () => {
  const { ctx, workspaceId, view, add, projectId } = await setup()
  let person = 'member@example.org'
  const due = '2027-10-14T06:00:00Z'
  vi.stubGlobal('fetch', async (url: URL) => {
    if (url.pathname.endsWith('/wiql')) return Response.json({ workItems: [{ id: 14 }] })
    if (url.pathname.endsWith('/workitemsbatch'))
      return Response.json({
        value: [
          {
            id: 14,
            fields: {
              'System.Title': 'Item',
              'System.TeamProject': 'repo',
              'System.State': 'Active',
              'System.AssignedTo': { displayName: 'Alex', uniqueName: person },
              'Microsoft.VSTS.Scheduling.DueDate': due,
            },
          },
        ],
      })
    return Response.json({ name: 'repo', id: '8847d451-4ed8-4430-b031-6cb3a02c27a2' })
  })
  const result = await connectors(ctx, {
    ...add,
    provider: 'azure',
    webhook: false,
    process: 'Agile',
    mapping: azureMappings.Agile,
  })
  const item = async () => (await view()).issues.find((i) => i.external?.provider === 'azure')!
  const before = await item()
  expect(before).toMatchObject({
    assigneeId: null,
    dueAt: new Date(due),
    external: { assignees: ['Alex'] },
  })
  for (const fields of [{ assigneeId: null }, { dueAt: null }, { dueDate: '2027-10-18' }])
    await expect(
      projectAction(ctx, workspaceId, { action: 'update', issueId: before.id, projectId, fields }),
    ).rejects.toThrow('read-only')
  person = 'Owner@Example.org'
  await connectors(ctx, { workspaceId, action: 'sync', id: result.changedId! })
  expect((await item()).assigneeId).toBe((await accountView(ctx)).account!.id)
})
test('disconnecting during a poll invalidates the response and clears credentials', async () => {
  const { ctx, workspaceId, entry, view, fetch, sync, remote } = await setup()
  let release!: (response: Response) => void
  const delayed = new Promise<Response>((resolve) => {
    release = resolve
  })
  remote.items[0].title = 'Late update'
  fetch.mockClear().mockImplementationOnce(() => delayed)
  const pending = sync()
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  await connectors(ctx, { workspaceId, action: 'disconnect', id: entry.id })
  release(Response.json({ id: 42, full_name: 'org/repo' }))
  await pending
  expect((await view()).issues[0]).toMatchObject({
    title: 'Example',
    external: { connected: false },
  })
})
test('a late token verification cannot reconnect a disconnected source', async () => {
  const { ctx, workspaceId, entry, fetch } = await setup()
  let release!: (response: Response) => void
  const delayed = new Promise<Response>((resolve) => {
    release = resolve
  })
  fetch.mockClear().mockImplementationOnce(() => delayed)
  const pending = connectors(ctx, {
    workspaceId,
    action: 'edit',
    id: entry.id,
    token: 'replacement',
    webhook: true,
    mapping: githubMapping,
    intervalMinutes: 5,
  })
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  await connectors(ctx, { workspaceId, action: 'disconnect', id: entry.id })
  release(Response.json({ id: 42, full_name: 'org/repo' }))
  await expect(pending).rejects.toThrow('connector changed')
  expect((await connectors(ctx, { workspaceId, action: 'list' })).entries[0].connected).toBe(false)
})

test('the first mapped source identity wins and clearing source values restores the local assignment and deadline', async () => {
  const { ctx, guest, workspaceId, entry, projectId, view, remote, sync } = await setup()
  const owner = (await accountView(ctx)).account!.id
  const other = (await accountView(guest)).account!.id
  const edit = {
    workspaceId,
    id: entry.id,
    action: 'edit',
    webhook: true,
    intervalMinutes: 5,
    mapping: githubMapping,
  } as const
  const identity = 'Contributor'
  await expect(
    connectors(ctx, { ...edit, identities: [{ identity, userId: other }] }),
  ).rejects.toThrow('workspace member')
  const { link } = await workspaceAction(ctx, {
    action: 'invite',
    workspaceId,
    email: 'member@example.org',
    role: 'member',
  })
  await workspaceAction(guest, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  const issueId = (await view()).issues[0].id
  const local = { assigneeId: owner, dueDate: '2028-07-14' }
  await projectAction(ctx, workspaceId, { action: 'update', issueId, projectId, fields: local })
  const due = '2028-06-14T13:00:00Z'
  Object.assign(remote.items[0], {
    milestone: { due_on: due },
    assignees: [
      { login: 'unmatched' },
      { login: 'contributor', email: 'owner@example.org' },
      { login: 'later', email: 'owner@example.org' },
    ],
  })
  await connectors(ctx, { ...edit, identities: [{ identity, userId: other }] })
  expect((await view()).issues[0]).toMatchObject({
    assigneeId: other,
    dueDate: null,
    dueAt: new Date(due),
    external: { assignees: ['unmatched', 'contributor', 'later'] },
  })
  Object.assign(remote.items[0], {
    milestone: { due_on: '2028-06-15T13:00:00Z' },
    assignees: [{ login: 'unknown' }],
  })
  await sync()
  expect((await view()).issues[0].assigneeId).toBeNull()
  Object.assign(remote.items[0], { milestone: null, assignees: [] })
  await sync()
  expect((await view()).issues[0]).toMatchObject({
    ...local,
    dueAt: null,
    external: { assignees: [], sourceDueAt: null },
  })
  await projectAction(ctx, workspaceId, {
    action: 'update',
    issueId,
    projectId,
    fields: { assigneeId: null, dueDate: null },
  })
})

test('synced deadlines never use the default reminders of the member who connected the source', async () => {
  const { ctx, sync, remote, view } = await setup()
  await workspaceAction(ctx, { action: 'defaults', timedMinutes: 30, allDayTime: '09:00' })
  const milestone = { due_on: '2099-10-14T07:00:00Z' }
  Object.assign(remote.items[0], { milestone })
  await sync()
  const [item] = (await view()).issues
  expect(item.dueAt ?? item.dueDate).toBeTruthy()
  expect(ctx.db.select().from(reminder).all()).toEqual([])
})

test('an imported issue with hostile Markdown neither blocks the server nor the other issues', async () => {
  const { sync, remote, view } = await setup()
  const bodies = ['>', ']', '*a_ ', 'a\n=\n'].map(
    (part) => '[[A]]\n\n' + part.repeat(60000 / part.length),
  )
  bodies.forEach((body, i) => remote.items.push({ ...sample, id: 2000 + i, number: 20 + i, body }))
  const started = Date.now()
  expect((await sync()).entries[0].lastError).toBeNull()
  expect(Date.now() - started).toBeLessThan(3000)
  expect((await view()).issues).toHaveLength(5)
})

test('a synced issue stays assigned to a former member', async () => {
  const { ctx, guest, workspaceId, projectId, sync, remote, view } = await setup()
  const { link } = await workspaceAction(ctx, {
    action: 'invite',
    workspaceId,
    email: 'member@example.org',
    role: 'member',
  })
  await workspaceAction(guest, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  const { members } = (await accountView(ctx)).account!
  const { id: memberId, userId } = members.find((m) => m.role === 'member')!
  const issueId = (await view()).issues[0].id
  await projectAction(ctx, workspaceId, {
    action: 'update',
    issueId,
    projectId,
    fields: { assigneeId: userId },
  })
  await workspaceAction(ctx, { action: 'remove', workspaceId, memberId })
  remote.items[0].title = 'Changed'
  expect((await sync()).entries[0].lastError).toBeNull()
  expect((await view()).issues[0]).toMatchObject({ title: 'Changed', assigneeId: userId })
})
