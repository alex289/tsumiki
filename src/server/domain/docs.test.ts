import { searchWorkspace } from './search'
import { eq } from 'drizzle-orm'
import { wikiLink } from '../db/schema'
import { backfillLinks, linkTargets } from './wiki'
import { test, expect } from 'vitest'
import { cookies, testInstance } from '../auth/test-support'
import { inviteSchema } from '../../lib/workspace'
import { accountView, workspaceAction, WorkspaceError } from './workspaces'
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

test('ordinary members can organize folders, edit shared docs and search the results', async () => {
  const { a, b } = await setup()
  await workspaceAction(a.ctx, { action: 'create', name: 'Shared' })
  const workspaceId = (await accountView(a.ctx)).account!.active.id
  const { link } = await workspaceAction(a.ctx, {
    action: 'invite',
    workspaceId,
    role: 'member',
    email: 'bob@example.org',
  })
  await workspaceAction(b.ctx, {
    action: 'accept',
    ...inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1)))),
  })
  const projectId = await projectAction(a.ctx, workspaceId, {
    action: 'project',
    name: 'Shared',
    key: 'TEAM',
    effortMode: 'points',
  })
  const write = (command: DocRequest['command']) =>
    docAction(b.ctx, { workspaceId, projectId, command })
  const root = await write(folder)
  const nested = await write({ ...folder, title: 'Plans' })
  await write({ action: 'organize', ...nested, title: 'Drafts', parentId: root.id })
  const doc = await write(page)
  const updated = await write({ action: 'organize', ...doc, title: 'Roadmap', parentId: nested.id })
  await write({ action: 'save', ...updated, body: 'Autumn launch' })
  const view = await projectView(a.ctx, { workspaceId, projectId, docs: true, docId: doc.id })
  expect(view.library?.selected).toMatchObject({
    title: 'Roadmap',
    parentId: nested.id,
    body: 'Autumn launch',
  })
  expect(view.library?.nodes).toContainEqual(
    expect.objectContaining({ id: nested.id, title: 'Drafts', parentId: root.id }),
  )
  expect(await searchWorkspace(b.ctx, workspaceId, 'autumn')).toMatchObject([{ id: doc.id }])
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
  expect(await linkTargets(a.ctx, a.workspaceId, a.projectId)).toEqual((await a.view()).targets)
  await expect(linkTargets(b.ctx, a.workspaceId, a.projectId)).rejects.toThrow(WorkspaceError)
  expect(await linkTargets(b.ctx, b.workspaceId, a.projectId)).toEqual([])
})

test('backlinks follow saves, aliases by case, cross-project keys and atomic doc renames', async () => {
  const { a, b } = await setup()
  const { projectId } = a
  const design = await a.write(page)
  const notes = await a.write({ ...page, title: 'Notes' })
  const other = await a.run({ action: 'project', name: 'Other', key: 'API', effortMode: 'points' })
  const external = await a.write(page, other)
  const foreign = await b.write(page)
  const text = 'See [[design]] and [[WEB-1]] and [[Design]]. Leave `[[Design]]`.'
  const draft = await a.write({ action: 'save', ...notes, body: text })
  await a.write({ action: 'save', ...external, body: text }, other)
  await b.write({ action: 'save', ...foreign, body: text })
  const statusId = (await a.view()).statuses[1].id
  const issueId = await a.run({
    action: 'issue',
    projectId,
    fields: {
      title: 'Publish',
      statusId,
      assigneeId: null,
      priority: 'None',
      effort: null,
      body: 'See [[Design]]',
      labelIds: [],
    },
  })
  const issue = () => projectView(a.ctx, { workspaceId: a.workspaceId, projectId, issueId })
  await a.run({ action: 'comment', issueId, projectId, body: 'Read [[Design]]' })
  expect((await issue()).backlinks.map((r) => r.sourceId).sort()).toEqual(
    [notes.id, external.id].sort(),
  )
  expect((await a.view(design.id)).backlinks.map((r) => r.kind).sort()).toEqual([
    'comment',
    'doc',
    'issue',
  ])
  await a.write({ action: 'organize', ...design, title: 'Plan', parentId: null })
  const current = (await a.view(notes.id)).library!.selected!
  expect(current.body).toBe('See [[Plan]] and [[WEB-1]] and [[Plan]]. Leave `[[Design]]`.')
  expect((await issue()).issues[0].body).toBe('See [[Plan]]')
  expect((await issue()).detail?.comments[0].body).toBe('Read [[Plan]]')
  expect((await a.view(external.id, other)).library?.selected?.body).toBe(text)
  expect((await b.view(foreign.id)).library?.selected?.body).toBe(text)
  await expect(a.write({ action: 'save', ...draft, body: 'stale' })).rejects.toThrow('changed')
  await a.write({ action: 'save', id: notes.id, revision: current.revision, body: '' })
  await a.run({ action: 'update', issueId, projectId, fields: { body: '' } })
  expect((await a.view(design.id)).backlinks.map((r) => r.kind)).toEqual(['comment'])
  expect((await issue()).backlinks.map((r) => r.sourceId)).toEqual([external.id])
})

test('startup indexes existing Markdown once within its own workspace', async () => {
  const { a, b } = await setup()
  const design = await a.write(page)
  const foreign = await b.write(page)
  const notes = await a.write({ ...page, title: 'Notes' })
  await a.write({ ...notes, action: 'save', body: '[[Design]]' })
  a.ctx.db.delete(wikiLink).where(eq(wikiLink.workspaceId, a.workspaceId)).run()
  backfillLinks(a.ctx.db)
  backfillLinks(a.ctx.db)
  expect((await a.view(design.id)).backlinks).toMatchObject([{ sourceId: notes.id }])
  expect((await b.view(foreign.id)).backlinks).toEqual([])
})
test('FTS searches current content only, including comments, without crossing workspace boundaries', async () => {
  const { a, b } = await setup()
  const search = (q: string) => searchWorkspace(a.ctx, a.workspaceId, q)
  await a.write({ ...folder, title: 'Café' })
  const doc = await a.write({ ...page, title: 'Café plan' })
  const saved = await a.write({ ...doc, action: 'save', body: 'Alpha crosslink' })
  await b.write({ ...page, title: 'Alpha hidden' })
  const statusId = (await a.view()).statuses[1].id
  const { projectId } = a
  const issueId = await a.run({
    action: 'issue',
    projectId,
    fields: {
      title: 'Alpha',
      statusId,
      assigneeId: null,
      priority: 'None',
      effort: null,
      body: 'Description',
      labelIds: [],
    },
  })
  const id = await a.run({ action: 'comment', issueId, projectId, body: 'Alpha discussion' })
  expect((await search('alp')).map((r) => r.kind).sort()).toEqual(['comment', 'doc', 'issue'])
  expect(await search('ALPHA "disc*')).toMatchObject([{ id, kind: 'comment', issueId, projectId }])
  expect(await search('cafe')).toMatchObject([{ id: doc.id }])
  expect(await search('WEB-1')).toMatchObject([{ id: issueId }])
  expect(await search('description')).toMatchObject([{ id: issueId }])
  expect(await search('()""*')).toEqual([])
  expect(await search('hidden')).toEqual([])
  await expect(searchWorkspace(b.ctx, a.workspaceId, 'Alpha')).rejects.toThrow(WorkspaceError)
  await a.write({ ...saved, action: 'save', body: 'Replaced' })
  await a.run({ action: 'update', issueId, projectId, fields: { title: 'Changed' } })
  expect(await search('alpha')).toMatchObject([{ id }])
  expect(await search('replac')).toMatchObject([{ id: doc.id }])
})

test('the graph resolves local doc links and omits other workspaces, issues, missing links and code', async () => {
  const { a, b } = await setup()
  const source = await a.write(page)
  const target = await a.write({ ...page, title: 'Plan' })
  await b.write({ ...page, title: 'Plan' })
  await a.write({ ...page, title: 'Isolated' })
  await a.write({
    ...source,
    action: 'save',
    body: '[[Plan]] [[PLAN]] [[Missing]] [[WEB-1]] `[[Isolated]]`',
  })
  const graph = (await a.view()).library!
  expect(graph.nodes).toHaveLength(3)
  expect(graph.edges).toEqual([{ from: source.id, to: target.id }])
  expect((await b.view()).library!.edges).toEqual([])
})
