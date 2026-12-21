import { expect, test } from 'vitest'
import { testInstance, cookies } from '../auth/test-support'
import { accountView, access } from './workspaces'
import { projectAction, projectView } from './projects'
import { connector, externalReference } from '../db/schema'
import { references } from './external'

test('source projections require a matching workspace and project and exclude credentials', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('member@example.org')) }
  const other = { ...instance, headers: cookies(await instance.signup('other@example.org')) }
  const account = (await accountView(ctx)).account!
  const workspaceId = account.active.id
  const grant = await access(ctx, workspaceId)
  const foreign = await access(other, (await accountView(other)).account!.active.id)
  const projectId = await projectAction(ctx, workspaceId, {
    action: 'project',
    key: 'WEB',
    name: 'Website',
    effortMode: 'points',
  })
  const statusId = (await projectView(ctx, { workspaceId, projectId })).statuses[1].id
  const issueId = await projectAction(ctx, workspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Remote',
      body: '',
      statusId,
      assigneeId: null,
      priority: 'None',
      effort: null,
      labelIds: [],
    },
  })
  ctx.db
    .insert(connector)
    .values({
      id: 'c',
      workspaceId,
      projectId,
      userId: grant.actor,
      provider: 'github',
      remote: 'org/repo',
      remoteId: '123',
      mapping: { open: 'Todo' },
      intervalMinutes: 5,
      token: 'hidden',
      createdAt: new Date(),
    })
    .run()
  ctx.db
    .insert(externalReference)
    .values({
      workspaceId,
      issueId,
      connectorId: 'c',
      externalId: '456',
      number: 1,
      url: 'https://github.com/org/repo/issues/1',
      state: 'open',
      labels: [],
      lastSyncAt: new Date(),
    })
    .run()
  const data = references(ctx.db, grant, projectId).get(issueId)
  expect(data).toMatchObject({ provider: 'github', number: 1, connected: true })
  expect(JSON.stringify(data)).not.toContain('hidden')
  expect(references(ctx.db, foreign, projectId).size).toBe(0)
  expect(references(ctx.db, grant, 'different').size).toBe(0)
})
