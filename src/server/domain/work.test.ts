import { expect, test } from 'vitest'
import { cookies, testInstance } from '../auth/test-support'
import { inviteSchema } from '../../lib/workspace'
import { docAction } from './docs'
import { changePin } from './pins'
import { projectAction, projectView } from './projects'
import { changeView } from './views'
import { accountView, WorkspaceError, workspaceAction } from './workspaces'

async function team() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const owner = { ...instance, headers: cookies(await instance.signup('owner@example.org')) }
  const guest = { ...instance, headers: cookies(await instance.signup('guest@example.org')) }
  const foreign = (await accountView(guest)).account!.active.id
  await workspaceAction(owner, { action: 'create', name: 'Shared' })
  const account = (await accountView(owner)).account!
  const workspaceId = account.active.id
  const projectId = await projectAction(owner, workspaceId, {
    action: 'project',
    name: 'Site',
    key: 'WEB',
    effortMode: 'points',
  })
  async function join() {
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
  }
  return { owner, guest, foreign, workspaceId, projectId, ownerId: account.id, join }
}

test('My work separates own, unassigned and other todos and counts only what is due', async () => {
  const { owner, guest, workspaceId, projectId, ownerId, join } = await team()
  await join()
  const add = (title: string, assigneeId: string | null, dueDate: string | null = null) =>
    projectAction(owner, workspaceId, { action: 'todo', fields: { title, assigneeId, dueDate } })
  await add('Mine', ownerId, '2000-01-01')
  await add('Free', null, '2000-01-01')
  await add('Later', ownerId, '2999-01-01')
  const issueId = await projectAction(owner, workspaceId, {
    action: 'issue',
    projectId,
    fields: {
      title: 'Overdue issue',
      body: '',
      priority: 'None',
      effort: null,
      assigneeId: ownerId,
      labelIds: [],
      dueDate: '2000-01-01',
    },
  })
  const view = await projectView(owner, { workspaceId, work: true })
  const own = view.work!.items.filter((item) => item.mine).map((item) => item.title)
  expect(own.sort()).toEqual(['Later', 'Mine', 'Overdue issue'])
  expect(view.due).toBe(2)
  // The issue was created without a status.
  const status = view.work!.statuses.find(
    (s) => s.id === view.work!.items.find((item) => item.id === issueId)!.statusId,
  )
  expect(status?.category).toBe('Todo')
  const other = await projectView(guest, { workspaceId, work: true })
  expect(other.work!.items.filter((item) => item.mine)).toEqual([])
  expect(other.work!.items.map((item) => item.title).sort()).toEqual(['Free', 'Later', 'Mine'])
  expect(other.due).toBe(0)
})

test('a personal todo belongs to its owner without an assignee', async () => {
  const { guest, foreign } = await team()
  await projectAction(guest, foreign, {
    action: 'todo',
    fields: { title: 'Private', dueDate: '2000-01-01' },
  })
  const view = await projectView(guest, { workspaceId: foreign, work: true })
  expect(view.work!.items).toMatchObject([{ title: 'Private', mine: true }])
  expect(view.due).toBe(1)
})

test('pins are personal, stay in their workspace and disappear with their target', async () => {
  const { owner, guest, foreign, workspaceId, projectId, join } = await team()
  const save = {
    workspaceId,
    projectId,
    action: 'save',
    name: 'Urgent',
    mode: 'list',
    shared: false,
    filters: { status: '', label: '', priority: 'Urgent', assignee: '' },
  } as const
  const personal = await changeView(owner, save)
  const shared = await changeView(owner, { ...save, name: 'Team', shared: true })
  const { id: docId } = await docAction(owner, {
    workspaceId,
    projectId,
    command: { action: 'create', kind: 'doc', title: 'Plan', parentId: null },
  })
  const pins = async (ctx: typeof owner, id = workspaceId) =>
    (await projectView(ctx, { workspaceId: id })).pins.map((pin) => pin.targetId)
  const pin = (kind: 'view' | 'doc', targetId: string, pinned = true) => ({
    kind,
    targetId,
    pinned,
  })
  await changePin(owner, workspaceId, pin('view', personal))
  await changePin(owner, workspaceId, pin('view', personal))
  await changePin(owner, workspaceId, pin('doc', docId))
  expect(await pins(owner)).toEqual([personal, docId])

  await expect(changePin(guest, workspaceId, pin('doc', docId))).rejects.toThrow(WorkspaceError)
  await expect(changePin(guest, foreign, pin('doc', docId))).rejects.toThrow('no longer available')
  await expect(changePin(guest, foreign, pin('view', shared))).rejects.toThrow(
    'no longer available',
  )
  await join()
  await expect(changePin(guest, workspaceId, pin('view', personal))).rejects.toThrow(
    'no longer available',
  )
  await changePin(guest, workspaceId, pin('view', shared))
  await changePin(guest, workspaceId, pin('doc', docId, false))
  expect(await pins(guest)).toEqual([shared])
  expect(await pins(owner)).toEqual([personal, docId])

  await changeView(owner, { workspaceId, projectId, action: 'delete', id: personal })
  await changeView(owner, { workspaceId, projectId, action: 'delete', id: shared })
  expect(await pins(owner)).toEqual([docId])
  expect(await pins(guest)).toEqual([])
  await changePin(owner, workspaceId, pin('doc', docId, false))
  expect(await pins(owner)).toEqual([])
})
