import { test, expect } from 'vitest'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, WorkspaceError } from './workspaces'
import { projectAction, projectView } from './projects'
import { docAction } from './docs'
import type { DocRequest } from '../../lib/docs'

async function setup() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  async function person(name: string) {
    const ctx = { ...instance, headers: cookies(await instance.signup(name + '@example.org')) }
    const workspaceId = (await accountView(ctx)).account!.active.id
    const run = (command: Parameters<typeof projectAction>[2]) =>
      projectAction(ctx, workspaceId, command)
    const projectId = await run({
      action: 'project',
      name: 'Site',
      key: 'WEB',
      effortMode: 'points',
    })
    const write = (command: DocRequest['command'], project = projectId) =>
      docAction(ctx, { workspaceId, projectId: project, command })
    const view = (docId?: string, project = projectId) =>
      projectView(ctx, { workspaceId, projectId: project, docs: true, docId })
    return { ctx, workspaceId, projectId, write, view, run }
  }
  return { a: await person('alice'), b: await person('bob') }
}
const page = { action: 'create', kind: 'doc', title: 'Design', parentId: null } as const
const folder = { ...page, kind: 'folder', title: 'Notes' } as const
test('nested folders and unique doc titles are project scoped and cannot escape the workspace', async () => {
  const { a, b } = await setup()
  const root = await a.write(folder)
  const child = await a.write({ ...folder, title: 'Nested', parentId: root.id })
  const doc = await a.write({ ...page, parentId: child.id })
  expect((await a.view(doc.id)).library?.selected).toMatchObject({
    title: 'Design',
    parentId: child.id,
  })
  await expect(a.write({ ...page, title: 'design' })).rejects.toThrow('unique')
  await expect(
    a.write({ action: 'organize', ...root, title: 'Notes', parentId: child.id }),
  ).rejects.toThrow('itself')
  const move = { action: 'organize', ...doc, parentId: null, title: 'Specs' } as const
  await expect(b.write(move)).rejects.toThrow(WorkspaceError)
  await expect(b.write({ ...folder, parentId: root.id })).rejects.toThrow(WorkspaceError)
  await expect(b.write(page, a.projectId)).rejects.toThrow(WorkspaceError)
  await expect(
    docAction(b.ctx, { workspaceId: a.workspaceId, projectId: a.projectId, command: page }),
  ).rejects.toThrow(WorkspaceError)
  expect((await b.view(doc.id)).library).toMatchObject({ nodes: [], selected: undefined })
  const other = await a.run({ action: 'project', name: 'Other', key: 'API', effortMode: 'points' })
  await a.write(page, other)
  await expect(a.write(move, other)).rejects.toThrow(WorkspaceError)
  await a.write(move)
  expect((await a.view(doc.id)).library?.selected).toMatchObject({ title: 'Specs', parentId: null })
})

test('saving Markdown compares revisions and rejects foreign documents and folders', async () => {
  const { a, b } = await setup()
  const doc = await a.write(page)
  const save = { action: 'save', ...doc, body: '# Title\n\n- [x] **Ship**' } as const
  await expect(b.write(save)).rejects.toThrow(WorkspaceError)
  await expect(a.write({ ...save, ...(await a.write(folder)) })).rejects.toThrow(
    'Document not found',
  )
  const result = await a.write(save)
  expect(result.revision).toBe(2)
  await expect(a.write({ ...save, body: 'stale' })).rejects.toThrow('changed')
  expect((await a.view(doc.id)).library?.selected?.body).toBe(save.body)
})

test('completion includes current project documents and keyed issues from this workspace only', async () => {
  const { a, b } = await setup()
  await b.write({ ...page, title: 'Secret' })
  await a.write(page)
  const project = await a.run({
    action: 'project',
    name: 'Other',
    key: 'API',
    effortMode: 'points',
  })
  await a.write({ ...page, title: 'Other project' }, project)
  const statusId = (await a.view(undefined, project)).statuses[1].id
  const issueId = await a.run({
    action: 'issue',
    projectId: project,
    fields: {
      title: 'Publish',
      statusId,
      assigneeId: null,
      priority: 'None',
      effort: null,
      body: '',
      labelIds: [],
    },
  })
  expect((await a.view()).targets).toMatchObject([
    { title: 'Design', kind: 'doc' },
    { kind: 'issue', key: 'API-1', status: 'Todo', id: issueId },
  ])
  expect((await b.view()).targets).toMatchObject([{ title: 'Secret' }])
})
