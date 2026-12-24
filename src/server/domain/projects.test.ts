import { inboxAction } from './inbox'
import { workspaceStream, publishChange } from './events'
import { eq } from 'drizzle-orm'
import { expect, test } from 'vitest'
import { activity, member } from '../db/schema'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, workspaceAction, WorkspaceError } from './workspaces'
import { projectAction, projectView } from './projects'
import { inviteSchema } from '../../lib/workspace'
import { projectCommand, type Command } from '../../lib/project'

async function pair() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  async function person(name: string) {
    const ctx = { ...instance, headers: cookies(await instance.signup(name + '@example.org')) }
    const account = (await accountView(ctx)).account!
    return { ctx, workspaceId: account.active.id, userId: account.id }
  }
  return { alice: await person('alice'), bob: await person('bob') }
}
const create = { action: 'project', name: 'Tsumiki', key: 'TSU', effortMode: 'points' } as const
test('project keys and effort modes belong to one active workspace', async () => {
  const { alice, bob } = await pair()
  const { ctx, workspaceId } = alice
  const projectId = await projectAction(ctx, workspaceId, create)
  await expect(projectAction(ctx, workspaceId, create)).rejects.toThrow('already in use')
  await expect(projectAction(bob.ctx, workspaceId, create)).rejects.toThrow(WorkspaceError)
  await expect(projectView(bob.ctx, { workspaceId, projectId })).rejects.toThrow(WorkspaceError)
  expect(
    (await projectView(bob.ctx, { workspaceId: bob.workspaceId, projectId })).current,
  ).toBeUndefined()
  await projectAction(bob.ctx, bob.workspaceId, { ...create, effortMode: 'sizes' })
  expect((await projectView(ctx, { workspaceId })).current).toMatchObject({
    key: 'TSU',
    effortMode: 'points',
  })
  expect(projectCommand.parse({ ...create, key: 'ab2' })).toMatchObject({ key: 'AB2' })
  expect(projectCommand.safeParse({ ...create, key: 'ab-3' }).success).toBe(false)
})

test('renaming a project keeps its key and stays inside the workspace', async () => {
  const { alice, bob } = await pair()
  const { ctx, workspaceId } = alice
  const projectId = await projectAction(ctx, workspaceId, create)
  const rename = { action: 'renameProject', projectId, name: 'Building blocks' } as const
  await expect(projectAction(bob.ctx, workspaceId, rename)).rejects.toThrow(WorkspaceError)
  await expect(projectAction(bob.ctx, bob.workspaceId, rename)).rejects.toThrow('not found')
  await projectAction(ctx, workspaceId, rename)
  expect((await projectView(ctx, { workspaceId, projectId })).current).toMatchObject({
    name: 'Building blocks',
    key: 'TSU',
  })
  const change = ctx.db.select().from(activity).where(eq(activity.action, 'renameProject')).get()
  expect(change).toMatchObject({
    workspaceId,
    source: 'ui',
    before: { name: 'Tsumiki' },
    after: { name: 'Building blocks' },
  })
  ctx.db.update(member).set({ role: 'member' }).where(eq(member.userId, alice.userId)).run()
  await expect(projectAction(ctx, workspaceId, rename)).rejects.toThrow('Only owners and admins')
})

test('projects start with all categories and Review, and statuses are isolated', async () => {
  const { alice, bob } = await pair()
  const { ctx, workspaceId } = alice
  const projectId = await projectAction(ctx, workspaceId, create)
  const view = await projectView(ctx, { workspaceId, projectId })
  expect(view.statuses.map((s) => s.name)).toEqual([
    'Backlog',
    'Todo',
    'In Progress',
    'Review',
    'Done',
    'Cancelled',
  ])
  expect(view.statuses[3].category).toBe('In Progress')
  const status = {
    action: 'status',
    projectId,
    name: 'Testing',
    color: '#112233',
    category: 'In Progress',
  } as const
  await expect(projectAction(bob.ctx, bob.workspaceId, status)).rejects.toThrow(WorkspaceError)
  const statusId = await projectAction(ctx, workspaceId, status)
  await projectAction(ctx, workspaceId, { ...status, statusId, name: 'QA' })
  expect((await projectView(ctx, { workspaceId })).statuses.at(-1)?.name).toBe('QA')
  const other = await projectAction(ctx, workspaceId, { ...create, key: 'WEB' })
  await expect(
    projectAction(ctx, workspaceId, { ...status, projectId: other, statusId }),
  ).rejects.toThrow(WorkspaceError)
})

async function projects() {
  const { alice, bob } = await pair()
  async function setup({ ctx, workspaceId, userId }: typeof alice) {
    const projectId = await projectAction(ctx, workspaceId, create)
    const view = () => projectView(ctx, { workspaceId, projectId })
    const statuses = (await view()).statuses
    const fields = {
      title: 'Test',
      body: '**task**',
      statusId: statuses[1].id,
      priority: 'High' as const,
      effort: '3',
      assigneeId: userId,
      labelIds: [] as string[],
    }
    const run = (c: Command) => projectAction(ctx, workspaceId, c)
    const add = (title: string) => run({ action: 'issue', projectId, fields: { ...fields, title } })
    return { ctx, workspaceId, userId, projectId, view, fields, statuses, run, add }
  }
  return { a: await setup(alice), b: await setup(bob) }
}
test('issues get independent sequential keys, with validated status, labels, effort and assignee', async () => {
  const { a, b } = await projects()
  const labelId = await a.run({ action: 'label', projectId: null, name: 'core', color: '#abcdef' })
  const ids = await Promise.all(['One', 'Two', 'Three'].map(a.add))
  const foreign = await b.add('Hidden')
  expect((await a.view()).issues.map((i) => i.key)).toEqual(['TSU-1', 'TSU-2', 'TSU-3'])
  expect((await b.view()).issues.map((i) => i.key)).toEqual(['TSU-1'])
  const update = { action: 'update', projectId: a.projectId, issueId: ids[0] } as const
  await a.run({ ...update, fields: { labelIds: [labelId] } })
  expect((await a.view()).issues.find((i) => i.id === ids[0])).toMatchObject({
    labelIds: [labelId],
    body: '**task**',
    effort: '3',
    assigneeId: a.userId,
  })
  for (const fields of [
    { assigneeId: b.userId },
    { statusId: b.statuses[0].id },
    { effort: 'XL' },
  ]) {
    await expect(a.run({ ...update, fields })).rejects.toThrow(WorkspaceError)
  }
  await expect(b.run({ ...update, fields: { title: 'No' } })).rejects.toThrow(WorkspaceError)
  await expect(a.run({ ...update, issueId: foreign, fields: { title: 'No' } })).rejects.toThrow(
    WorkspaceError,
  )
  await expect(
    b.run({ ...update, projectId: b.projectId, issueId: foreign, fields: { labelIds: [labelId] } }),
  ).rejects.toThrow(WorkspaceError)
  await expect(
    b.run({ action: 'label', projectId: a.projectId, name: 'No', color: '#123456' }),
  ).rejects.toThrow(WorkspaceError)
  expect((await b.view()).issues[0].title).toBe('Hidden')
})
test('relations are bidirectional, workspace-scoped and acyclic for parent links', async () => {
  const { a, b } = await projects()
  const issueId = await a.add('Parent')
  const targetId = await a.add('Child')
  const hidden = await b.add('Hidden')
  const link = {
    action: 'link',
    projectId: a.projectId,
    issueId,
    targetId,
    reverse: false,
    type: 'parent',
  } as const
  const read = (id: string) =>
    projectView(a.ctx, { workspaceId: a.workspaceId, projectId: a.projectId, issueId: id })
  const relationId = await a.run(link)
  expect((await read(issueId)).detail?.relations[0].label).toBe('Parent of')
  expect((await read(targetId)).detail?.relations[0].label).toBe('Sub-issue of')
  expect((await read(hidden)).detail).toBeNull()
  await expect(a.run({ ...link, reverse: true })).rejects.toThrow(WorkspaceError)
  await expect(a.run({ ...link, targetId: hidden })).rejects.toThrow(WorkspaceError)
  await expect(
    b.run({ action: 'unlink', projectId: b.projectId, issueId: hidden, relationId }),
  ).rejects.toThrow(WorkspaceError)
  await a.run({ action: 'unlink', projectId: a.projectId, issueId, relationId })
  await a.run({ ...link, type: 'blocks', reverse: true })
  await a.run({ ...link, type: 'relates' })
  expect((await read(issueId)).detail?.relations.map((r) => r.label).sort()).toEqual([
    'Blocked by',
    'Relates to',
  ])
  expect((await read(targetId)).detail?.relations.map((r) => r.label).sort()).toEqual([
    'Blocks',
    'Relates to',
  ])
})

test('comments require issue membership and attribute the authenticated user', async () => {
  const { a, b } = await projects()
  const issueId = await a.add('Test')
  const command = {
    action: 'comment',
    issueId,
    projectId: a.projectId,
    body: '**Updated**',
  } as const
  await expect(b.run(command)).rejects.toThrow(WorkspaceError)
  await expect(b.run({ ...command, projectId: b.projectId })).rejects.toThrow(WorkspaceError)
  await a.run(command)
  const result = await projectView(a.ctx, {
    workspaceId: a.workspaceId,
    projectId: a.projectId,
    issueId,
  })
  expect(result.detail?.comments).toMatchObject([{ body: command.body, authorId: a.userId }])
  expect(projectCommand.safeParse({ ...command, authorId: b.userId }).success).toBe(false)
})

test('activity records only committed changes with a server-supplied source', async () => {
  const { a, b } = await projects()
  const issueId = await a.add('Original')
  const update = {
    action: 'update',
    issueId,
    projectId: a.projectId,
    fields: { title: 'Renamed' },
  } as const
  expect(projectCommand.safeParse({ ...update, source: 'mcp' }).success).toBe(false)
  await projectAction(a.ctx, a.workspaceId, update, { source: 'mcp', clientName: 'Test client' })
  await expect(b.run(update)).rejects.toThrow(WorkspaceError)
  await expect(a.run({ ...update, fields: { assigneeId: b.userId } })).rejects.toThrow(
    WorkspaceError,
  )
  const result = await projectView(a.ctx, {
    workspaceId: a.workspaceId,
    projectId: a.projectId,
    issueId,
  })
  expect(result.detail?.history).toMatchObject([
    { actorId: a.userId, source: 'ui', action: 'issue' },
    {
      actorId: a.userId,
      source: 'mcp',
      clientName: 'Test client',
      before: { title: 'Original' },
      after: { title: 'Renamed' },
    },
  ])
  expect(
    (await projectView(b.ctx, { workspaceId: b.workspaceId, projectId: b.projectId, issueId }))
      .detail,
  ).toBeNull()
})

test('moving an issue ranks it between its neighbors without rewriting other ranks', async () => {
  const { a, b } = await projects()
  await Promise.all(['One', 'Two', 'Three'].map(a.add))
  const original = (await a.view()).issues
  const [first, second, third] = original.map((i) => i.id)
  const move = {
    action: 'update',
    projectId: a.projectId,
    issueId: third,
    fields: { statusId: a.fields.statusId },
    beforeId: second,
  } as const
  await a.run(move)
  const ordered = (await a.view()).issues
  expect(ordered.map((i) => i.id)).toEqual([first, third, second])
  expect(ordered[0].rank).toBe(original[0].rank)
  expect(ordered[2].rank).toBe(original[1].rank)
  await expect(a.run({ ...move, beforeId: await b.add('Hidden') })).rejects.toThrow(WorkspaceError)
  await a.run({ ...move, fields: { statusId: a.statuses[4].id }, beforeId: null })
  expect((await a.view()).issues.find((i) => i.id === third)?.statusId).toBe(a.statuses[4].id)
})

test('streams isolate subscriptions and stop after sign-out', async () => {
  const { alice, bob } = await pair()
  const { ctx, workspaceId } = alice
  const controller = new AbortController()
  const stream = (context: typeof ctx) => workspaceStream(context, workspaceId, controller.signal)
  expect((await stream(bob.ctx)).status).toBe(403)
  expect((await stream({ ...ctx, headers: new Headers() })).status).toBe(403)
  const response = await stream(ctx)
  const reader = response.body!.getReader()
  const decode = async () => new TextDecoder().decode((await reader.read()).value)
  expect(await decode()).toContain('ready')
  await projectAction(bob.ctx, bob.workspaceId, create)
  await projectAction(ctx, workspaceId, create)
  expect(await decode()).toBe('data: changed\n\n')
  await ctx.send('sign-out', {}, ctx.headers)
  publishChange(ctx.db, workspaceId)
  expect((await reader.read()).done).toBe(true)
  controller.abort()
})
test('members collaborate on issues while only admins and owners manage workflows', async () => {
  const { alice, bob } = await pair()
  await workspaceAction(alice.ctx, { action: 'create', name: 'Shared' })
  const workspaceId = (await accountView(alice.ctx)).account!.active.id
  const { link } = await workspaceAction(alice.ctx, {
    action: 'invite',
    workspaceId,
    role: 'member',
    email: 'bob@example.org',
  })
  const invite = inviteSchema.parse(
    Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1))),
  )
  await workspaceAction(bob.ctx, { action: 'accept', ...invite })
  const projectId = await projectAction(alice.ctx, workspaceId, { ...create, effortMode: 'sizes' })
  const run = (c: Command) => projectAction(bob.ctx, workspaceId, c)
  const status = {
    action: 'status',
    projectId,
    name: 'Staging',
    category: 'In Progress',
    color: '#abcdef',
  } as const
  await expect(run({ ...create, key: 'WEB' })).rejects.toThrow(WorkspaceError)
  await expect(run(status)).rejects.toThrow(WorkspaceError)
  const view = await projectView(bob.ctx, { workspaceId, projectId })
  expect(view.canManage).toBe(false)
  const labelId = await run({ action: 'label', projectId, name: 'UI', color: '#112233' })
  const fields = {
    title: 'Home',
    body: '',
    priority: 'Medium',
    effort: 'L',
    statusId: view.statuses[1].id,
    assigneeId: alice.userId,
    labelIds: [labelId],
  } as const
  const issueId = await run({
    action: 'issue',
    projectId,
    fields: { ...fields, labelIds: [labelId] },
  })
  await expect(
    run({ action: 'update', issueId, projectId, fields: { effort: '3' } }),
  ).rejects.toThrow(WorkspaceError)
  await run({ action: 'comment', issueId, projectId, body: 'Markdown' })
  const memberId = (await accountView(bob.ctx)).account!.members.find(
    (m) => m.userId === bob.userId,
  )!.id
  await workspaceAction(alice.ctx, { action: 'role', workspaceId, memberId, role: 'admin' })
  await run(status)
  await run({ ...create, key: 'WEB' })
  const other = (await projectView(alice.ctx, { workspaceId })).projects.find(
    (p) => p.key === 'WEB',
  )!
  const otherView = await projectView(bob.ctx, { workspaceId, projectId: other.id })
  expect(otherView.labels).toHaveLength(0)
  await expect(
    run({
      action: 'issue',
      projectId: other.id,
      fields: { ...fields, effort: null, statusId: otherView.statuses[0].id, labelIds: [labelId] },
    }),
  ).rejects.toThrow(WorkspaceError)
})

test('inbox follows member workspaces and watchers while reads and reminders stay private', async () => {
  const { alice, bob } = await pair()
  await workspaceAction(alice.ctx, { action: 'create', name: 'Shared' })
  const workspaceId = (await accountView(alice.ctx)).account!.active.id
  const { link } = await workspaceAction(alice.ctx, {
    action: 'invite',
    workspaceId,
    role: 'member',
    email: 'bob@example.org',
  })
  await workspaceAction(bob.ctx, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  const run = (c: Command) => projectAction(alice.ctx, workspaceId, c)
  const projectId = await run(create)
  const view = () => projectView(bob.ctx, { workspaceId, inbox: true })
  const statuses = (await view()).statuses
  const issueId = await run({
    action: 'issue',
    projectId,
    fields: {
      title: 'Private rules',
      assigneeId: bob.userId,
      statusId: statuses[1].id,
      priority: 'None',
      effort: null,
      body: '',
      labelIds: [],
      reminders: [{ kind: 'absolute', at: '2099-01-01T10:00:00Z' }],
    },
  })
  expect((await view()).issues[0].reminders).toEqual([])
  expect((await view()).entries[0].event.kind).toBe('assigned')
  const comment = { action: 'comment', issueId, projectId, body: 'Hello @bob' } as const
  await run(comment)
  await run({ ...comment, body: 'next step' })
  await run({ action: 'update', issueId, projectId, fields: { statusId: statuses[2].id } })
  const current = await view()
  expect(current.unread).toBe(1)
  expect(current.entries[0].event).toMatchObject({
    kind: 'status',
    count: 4,
    included: ['assigned', 'mention', 'comment', 'status'],
  })
  const read = { action: 'read', id: current.entries[0].event.id } as const
  await expect(inboxAction(alice.ctx, workspaceId, read)).rejects.toThrow(WorkspaceError)
  await workspaceAction(bob.ctx, { action: 'switch', workspaceId: bob.workspaceId })
  const personal = () => projectView(bob.ctx, { workspaceId: bob.workspaceId, inbox: true })
  expect((await personal()).unread).toBe(1)
  await inboxAction(bob.ctx, bob.workspaceId, read)
  expect((await personal()).unread).toBe(0)
  await run({ ...comment, body: 'After read' })
  expect((await personal()).unread).toBe(1)
  await inboxAction(bob.ctx, bob.workspaceId, { action: 'readAll' })
  expect((await personal()).unread).toBe(0)
  await expect(inboxAction(bob.ctx, alice.workspaceId, { action: 'readAll' })).rejects.toThrow(
    WorkspaceError,
  )
})

test('My work shows only my open issues across memberships and rejects foreign scopes', async () => {
  const { a, b } = await projects()
  const personal = await a.add('My private issue')
  await b.add('Hidden')
  await workspaceAction(a.ctx, { action: 'create', name: 'Shared' })
  const workspaceId = (await accountView(a.ctx)).account!.active.id
  const projectId = await projectAction(a.ctx, workspaceId, create)
  const statusId = (await projectView(a.ctx, { workspaceId })).statuses[1].id
  const shared = await projectAction(a.ctx, workspaceId, {
    action: 'issue',
    projectId,
    fields: { ...a.fields, statusId },
  })
  await projectAction(a.ctx, workspaceId, {
    action: 'issue',
    projectId,
    fields: { ...a.fields, statusId, assigneeId: null },
  })
  const ids = async () =>
    (await projectView(a.ctx, { workspaceId, work: true })).work!.items.map((i) => i.id).sort()
  expect(await ids()).toEqual([personal, shared].sort())
  await expect(projectView(b.ctx, { workspaceId, work: true })).rejects.toThrow(WorkspaceError)
  const other = await projectView(b.ctx, { workspaceId: b.workspaceId, work: true })
  expect(other.work!.items.map((i) => i.title)).toEqual(['Hidden'])
  const view = await projectView(a.ctx, { workspaceId, issueId: shared })
  expect(view.current?.id).toBe(projectId)
  expect(view.detail?.issueId).toBe(shared)
  expect(view.openIssues).toEqual({ [projectId]: 2 })
  await projectAction(a.ctx, workspaceId, {
    action: 'update',
    projectId,
    issueId: shared,
    fields: { statusId: view.statuses.find((s) => s.category === 'Done')!.id },
  })
  expect(await ids()).toEqual([personal])
})

test('invitations, document mentions and agent actions reach their intended recipients only', async () => {
  const { alice, bob } = await pair()
  await workspaceAction(alice.ctx, { action: 'create', name: 'Shared' })
  const workspaceId = (await accountView(alice.ctx)).account!.active.id
  const { link } = await workspaceAction(alice.ctx, {
    action: 'invite',
    workspaceId,
    role: 'member',
    email: 'bob@example.org',
  })
  const invite = inviteSchema.parse(
    Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1))),
  )
  const notice = await projectView(bob.ctx, { workspaceId: bob.workspaceId, inbox: true })
  expect(notice.entries[0]).toMatchObject({ title: 'Shared', event: { kind: 'invitation' } })
  expect(JSON.stringify(notice.entries)).not.toContain(invite.invitationId)
  await expect(projectView(bob.ctx, { workspaceId, inbox: true })).rejects.toThrow(WorkspaceError)
  await workspaceAction(bob.ctx, { action: 'accept', ...invite })
  const projectId = await projectAction(alice.ctx, workspaceId, create)
  const view = () => projectView(bob.ctx, { workspaceId, inbox: true })
  const { docAction } = await import('./docs')
  const { id } = await docAction(alice.ctx, {
    workspaceId,
    projectId,
    command: {
      action: 'create',
      kind: 'doc',
      parentId: null,
      title: 'Plan',
    },
  })
  await docAction(alice.ctx, {
    workspaceId,
    projectId,
    command: {
      action: 'save',
      id,
      revision: 1,
      body: '@bob take a look',
    },
  })
  expect((await view()).entries[0]).toMatchObject({
    title: 'Plan',
    projectId,
    event: { kind: 'mention', docId: id },
  })
  const agent = { source: 'mcp', clientName: 'Test agent' } as const
  const issueId = await projectAction(alice.ctx, workspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'New',
      body: '',
      priority: 'None',
      effort: null,
      assigneeId: bob.userId,
      statusId: (await view()).statuses[1].id,
      labelIds: [],
    },
  })
  await projectAction(
    alice.ctx,
    workspaceId,
    { action: 'update', issueId, projectId, fields: { title: 'Edited' } },
    agent,
  )
  expect((await view()).entries.find((e) => e.event.issueId === issueId)?.event).toMatchObject({
    kind: 'agent',
    clientName: 'Test agent',
    count: 2,
  })
  expect((await projectView(alice.ctx, { workspaceId, inbox: true })).entries[0].event.kind).toBe(
    'agent',
  )
})
