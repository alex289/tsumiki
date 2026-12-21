import { test, expect } from 'vitest'
import { cookies, testInstance } from '../auth/test-support'
import { inviteSchema } from '../../lib/workspace'
import { accountView, WorkspaceError, workspaceAction, access } from './workspaces'
import { projectAction, projectView } from './projects'
import { changeView, projectViews } from './views'

test('private views stay personal and only managers can write shared views inside the correct project', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('user@example.org')) }
  const other = { ...instance, headers: cookies(await instance.signup('other@example.org')) }
  const foreign = await access(other, (await accountView(other)).account!.active.id)
  await workspaceAction(ctx, { action: 'create', name: 'Shared' })
  const workspaceId = (await accountView(ctx)).account!.active.id
  const projectId = await projectAction(ctx, workspaceId, {
    action: 'project',
    name: 'Site',
    key: 'WEB',
    effortMode: 'points',
  })
  const scope = { workspaceId, projectId }
  const save = {
    ...scope,
    action: 'save',
    name: 'Mine',
    mode: 'list',
    shared: false,
    filters: { status: '', label: '', priority: 'High', assignee: '' },
  } as const
  const id = await changeView(ctx, save)
  const shared = await changeView(ctx, { ...save, name: 'Everyone', shared: true })
  expect(projectViews(ctx.db, foreign, projectId)).toEqual([])
  await expect(changeView(other, save)).rejects.toThrow(WorkspaceError)
  const { link } = await workspaceAction(ctx, {
    action: 'invite',
    workspaceId,
    email: 'other@example.org',
    role: 'member',
  })
  await workspaceAction(other, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  expect((await projectView(other, scope)).views.map((v) => v.id)).toEqual([shared])
  await expect(changeView(other, { ...save, shared: true })).rejects.toThrow('admins')
  await expect(changeView(other, { ...save, id: shared })).rejects.toThrow('admins')
  await expect(changeView(other, { ...save, id })).rejects.toThrow('unavailable')
  await expect(changeView(other, { ...scope, action: 'delete', id: shared })).rejects.toThrow(
    'admins',
  )
  await expect(
    changeView(other, { ...save, filters: { ...save.filters, status: 'foreign' } }),
  ).rejects.toThrow('unavailable')
  const privateId = await changeView(other, save)
  await changeView(other, { ...save, id: privateId, name: 'Changed' })
  await changeView(other, { ...scope, action: 'delete', id: privateId })
  expect((await projectView(ctx, scope)).views).toHaveLength(2)
})
