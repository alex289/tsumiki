import { expect, test } from 'vitest'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, WorkspaceError } from './workspaces'
import { projectAction, projectView } from './projects'
import { projectCommand } from '../../lib/project'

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
