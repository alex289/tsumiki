import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { expect, test } from 'vitest'
import { cookies, testInstance } from '../auth/test-support'
import { activity, connector, issue } from '../db/schema'
import { docAction } from './docs'
import { projectAction, projectView } from './projects'
import { statsView } from './stats'
import { accountView, WorkspaceError, workspaceAction } from './workspaces'

async function setup() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const owner = { ...instance, headers: cookies(await instance.signup('owner@example.org')) }
  const outsider = { ...instance, headers: cookies(await instance.signup('outsider@example.org')) }
  await workspaceAction(owner, { action: 'create', name: 'Core Team' })
  const ownerAccount = (await accountView(owner)).account!
  const outsiderAccount = (await accountView(outsider)).account!
  const workspaceId = ownerAccount.active.id
  const foreignWorkspaceId = outsiderAccount.active.id
  const webId = await projectAction(owner, workspaceId, {
    action: 'project',
    name: 'Web App',
    key: 'WEB',
    effortMode: 'points',
  })
  const apiId = await projectAction(owner, workspaceId, {
    action: 'project',
    name: 'Core API',
    key: 'API',
    effortMode: 'points',
  })
  const foreignProjectId = await projectAction(outsider, foreignWorkspaceId, {
    action: 'project',
    name: 'Secret',
    key: 'SEC',
    effortMode: 'points',
  })
  return {
    instance,
    owner,
    outsider,
    ownerId: ownerAccount.id,
    workspaceId,
    foreignWorkspaceId,
    webId,
    apiId,
    foreignProjectId,
  }
}

test('enforces workspace isolation and blocks cross-workspace project filters', async () => {
  const { owner, outsider, workspaceId, foreignWorkspaceId, foreignProjectId } = await setup()

  // Outsider cannot read owner's workspace stats.
  await expect(statsView(outsider, { workspaceId, range: '30d' })).rejects.toThrow(WorkspaceError)

  // Owner cannot filter their workspace by a project from another workspace.
  await expect(
    statsView(owner, { workspaceId, projectId: foreignProjectId, range: '30d' }),
  ).rejects.toThrow('Project unavailable.')

  // Issues and docs in another workspace never leak into owner's stats.
  await projectAction(outsider, foreignWorkspaceId, {
    action: 'issue',
    projectId: foreignProjectId,
    fields: {
      title: 'Private issue',
      body: '',
      priority: 'Urgent',
      effort: '8',
      assigneeId: null,
      labelIds: [],
    },
  })
  await docAction(outsider, {
    workspaceId: foreignWorkspaceId,
    projectId: foreignProjectId,
    command: { action: 'create', kind: 'doc', title: 'Private note', parentId: null },
  })

  const stats = await statsView(owner, { workspaceId, range: '30d' })
  expect(stats.kpis.openIssues).toBe(0)
  expect(stats.docs.total).toBe(0)
  expect(stats.projects.map((p) => p.key)).toEqual(['WEB', 'API'])
})

test('returns clean zeros for an empty workspace', async () => {
  const { owner, workspaceId } = await setup()
  const stats = await statsView(owner, { workspaceId, range: '14d' })
  expect(stats.kpis).toEqual({
    openIssues: 0,
    inProgressOrReview: 0,
    netBacklogDelta: 0,
    completedInWindow: 0,
    completedDeltaPct: null,
    medianCycleDays: null,
    cycleDeltaDays: null,
    overdue: 0,
    dueSoon: 0,
  })
  expect(stats.flow).toHaveLength(7)
  expect(stats.docs).toEqual({ total: 0, updatedInRange: 0, wikilinks: 0, linkedPct: 0 })
  expect(stats.todos).toEqual({ open: 0, doneInRange: 0, recurring: 0 })
  expect(stats.storage.usedBytes).toBe(0)
})

test('aggregates issues, cycle time, activity sources, docs, todos and project filters', async () => {
  const { instance, owner, ownerId, workspaceId, webId, apiId } = await setup()
  const now = new Date('2026-12-28T12:00:00Z')

  const webView = await projectView(owner, { workspaceId, projectId: webId })
  const statusOf = (name: string) => webView.statuses.find((s) => s.name === name)!.id

  // 1. Completed WEB issue: In Progress on Dec 22 -> Done on Dec 26 (4.0 days cycle time)
  const doneId = await projectAction(owner, workspaceId, {
    action: 'issue',
    projectId: webId,
    fields: {
      title: 'Ship charts',
      body: 'Linked to [[Architecture]]',
      priority: 'High',
      effort: '5',
      assigneeId: ownerId,
      labelIds: [],
    },
  })
  await projectAction(owner, workspaceId, {
    action: 'update',
    projectId: webId,
    issueId: doneId,
    fields: { statusId: statusOf('In Progress') },
  })
  await projectAction(owner, workspaceId, {
    action: 'update',
    projectId: webId,
    issueId: doneId,
    fields: { statusId: statusOf('Done') },
  })
  // Adjust timestamps deterministically for cycle time and flow checks.
  const doneActivities = instance.db
    .select()
    .from(activity)
    .where(eq(activity.issueId, doneId))
    .all()
  const startRow = doneActivities.find((a) => a.after.statusId === statusOf('In Progress'))!
  const endRow = doneActivities.find((a) => a.after.statusId === statusOf('Done'))!
  instance.db
    .update(issue)
    .set({
      createdAt: new Date('2026-12-20T12:00:00Z'),
      updatedAt: new Date('2026-12-26T12:00:00Z'),
    })
    .where(eq(issue.id, doneId))
    .run()
  instance.db
    .update(activity)
    .set({ createdAt: new Date('2026-12-22T12:00:00Z') })
    .where(eq(activity.id, startRow.id))
    .run()
  instance.db
    .update(activity)
    .set({ createdAt: new Date('2026-12-26T12:00:00Z'), source: 'mcp', clientName: 'Claude' })
    .where(eq(activity.id, endRow.id))
    .run()

  // 2. Open overdue Review issue in WEB (High, 3 pts)
  const reviewId = await projectAction(owner, workspaceId, {
    action: 'issue',
    projectId: webId,
    fields: {
      title: 'Fix auth redirect',
      body: '',
      statusId: statusOf('Review'),
      priority: 'Urgent',
      effort: '3',
      assigneeId: ownerId,
      labelIds: [],
      dueDate: '2026-12-20',
    },
  })
  instance.db
    .update(issue)
    .set({ createdAt: new Date('2026-12-21T10:00:00Z') })
    .where(eq(issue.id, reviewId))
    .run()

  // 3. Open issue in API due this week (Medium, 5 pts)
  const apiIssueId = await projectAction(owner, workspaceId, {
    action: 'issue',
    projectId: apiId,
    fields: {
      title: 'Add stats query',
      body: '',
      priority: 'Medium',
      effort: '5',
      assigneeId: null,
      labelIds: [],
      dueDate: '2026-12-29',
    },
  })
  instance.db
    .update(issue)
    .set({ createdAt: new Date('2026-12-25T10:00:00Z') })
    .where(eq(issue.id, apiIssueId))
    .run()

  // Connector activity & GitHub connector on WEB
  instance.db
    .insert(connector)
    .values({
      id: randomUUID(),
      workspaceId,
      projectId: webId,
      userId: ownerId,
      provider: 'github',
      remote: 'org/web',
      remoteId: 'org/web',
      mapping: { open: 'Todo', closed: 'Done' },
      intervalMinutes: 5,
      createdAt: now,
    })
    .run()
  instance.db
    .insert(activity)
    .values({
      id: randomUUID(),
      workspaceId,
      issueId: reviewId,
      actorId: ownerId,
      entityId: reviewId,
      action: 'update',
      source: 'connector',
      clientName: 'GitHub',
      before: {},
      after: {},
      createdAt: new Date('2026-12-27T10:00:00Z'),
    })
    .run()

  // Docs & wikilinks in WEB
  const { id: doc1 } = await docAction(owner, {
    workspaceId,
    projectId: webId,
    command: { action: 'create', kind: 'doc', title: 'Architecture', parentId: null },
  })
  const { id: doc2 } = await docAction(owner, {
    workspaceId,
    projectId: webId,
    command: { action: 'create', kind: 'doc', title: 'Changelog', parentId: null },
  })
  await docAction(owner, {
    workspaceId,
    projectId: webId,
    command: { action: 'save', id: doc1, body: 'See [[Changelog]]', revision: 1 },
  })
  void doc2

  // Todos: 1 open recurring, 1 completed in window
  await projectAction(owner, workspaceId, {
    action: 'todo',
    fields: { title: 'Weekly review', recurrence: 'weekly', dueDate: '2026-12-30' },
  })
  const doneTodo = await projectAction(owner, workspaceId, {
    action: 'todo',
    fields: { title: 'Buy coffee' },
  })
  await projectAction(owner, workspaceId, {
    action: 'editTodo',
    issueId: doneTodo,
    fields: { done: true },
  })
  instance.db
    .update(issue)
    .set({ completedAt: new Date('2026-12-27T09:00:00Z') })
    .where(eq(issue.id, doneTodo))
    .run()

  const allStats = await statsView(owner, { workspaceId, range: '30d' }, now)
  expect(allStats.kpis.openIssues).toBe(2)
  expect(allStats.kpis.inProgressOrReview).toBe(1)
  expect(allStats.kpis.completedInWindow).toBe(1)
  expect(allStats.kpis.medianCycleDays).toBe(4)
  expect(allStats.kpis.overdue).toBe(1)
  expect(allStats.kpis.dueSoon).toBe(1)
  expect(allStats.statuses.find((s) => s.key === 'Review')?.count).toBe(1)
  expect(allStats.statuses.find((s) => s.key === 'Done')?.count).toBe(1)
  expect(allStats.priorities.find((p) => p.priority === 'Urgent')).toEqual({
    priority: 'Urgent',
    count: 1,
    points: 3,
  })
  expect(allStats.priorities.find((p) => p.priority === 'Medium')).toEqual({
    priority: 'Medium',
    count: 1,
    points: 5,
  })
  expect(allStats.docs.total).toBe(2)
  expect(allStats.docs.wikilinks).toBeGreaterThanOrEqual(1)
  expect(allStats.docs.linkedPct).toBe(100)
  expect(allStats.todos).toEqual({ open: 1, doneInRange: 1, recurring: 1 })
  expect(allStats.activityBySource.reduce((sum, b) => sum + b.agent, 0)).toBeGreaterThanOrEqual(1)
  expect(allStats.activityBySource.reduce((sum, b) => sum + b.connector, 0)).toBe(1)
  expect(allStats.projects.find((p) => p.key === 'WEB')?.sources).toEqual(['github'])
  expect(allStats.projects.find((p) => p.key === 'API')?.sources).toEqual([])

  // Project-scoped stats filter metrics to API while keeping full projects list.
  const apiStats = await statsView(owner, { workspaceId, projectId: apiId, range: '30d' }, now)
  expect(apiStats.kpis.openIssues).toBe(1)
  expect(apiStats.kpis.overdue).toBe(0)
  expect(apiStats.kpis.dueSoon).toBe(1)
  expect(apiStats.docs.total).toBe(0)
  expect(apiStats.projects).toHaveLength(2)
})
