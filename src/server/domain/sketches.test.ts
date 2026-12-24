import { test, expect } from 'vitest'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, WorkspaceError } from './workspaces'
import { projectAction } from './projects'
import { sketches } from './sketches'
import { wikiSpans } from '../../lib/wiki'

test('sketch embeds are separate from wikilinks and ignore literal code', () => {
  const body = '![[Plan.excalidraw]] and `![[Other.excalidraw]]` [[Doc]]'
  expect(wikiSpans(body, true).map((x) => x.key)).toEqual(['plan.excalidraw'])
  expect(wikiSpans(body).map((x) => x.key)).toEqual(['doc'])
  const images = '![[Shot.PNG]] ![[files/a.jpeg|300]] `![[b.png]]` ![[Doc]] ![[c.svg]] [[d.png]]'
  expect(wikiSpans(images, true).map((x) => x.key)).toEqual(['shot.png', 'files/a.jpeg|300'])
})
test('long texts with unfinished embeds do not keep the page busy', () => {
  for (const part of ['.png|', '![[', '![[a.png|', '.excalidraw', '![[.png]'])
    for (const start of ['![[', '']) {
      const body = start + part.repeat(500_000 / part.length)
      const before = performance.now()
      wikiSpans(body + ' ![[b.png]]', true)
      // This took minutes when one expression matched the brackets and the name.
      expect(performance.now() - before).toBeLessThan(2000)
    }
})
test('sketch names and revisions are scoped to one workspace and project', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('user@example.org')) }
  const other = { ...instance, headers: cookies(await instance.signup('other@example.org')) }
  const workspaceId = (await accountView(ctx)).account!.active.id
  const projectId = await projectAction(ctx, workspaceId, {
    action: 'project',
    name: 'Site',
    key: 'WEB',
    effortMode: 'points',
  })
  const scope = { workspaceId, projectId }
  const drawing = { scene: '{"type":"excalidraw","version":2,"elements":[]}', svg: '<svg></svg>' }
  const create = {
    ...scope,
    ...drawing,
    action: 'create',
    parentId: null,
    name: 'Plan.excalidraw',
  } as const
  const { id, revision } = await sketches(ctx, create)
  const update = { ...scope, ...drawing, action: 'save', id, revision } as const
  const read = { ...scope, action: 'read', id } as const
  for (const cmd of [create, read, update])
    await expect(sketches(other, cmd)).rejects.toThrow(WorkspaceError)
  await expect(sketches(ctx, { ...create, name: 'plan.excalidraw' })).rejects.toThrow('unique')
  await sketches(ctx, update)
  await expect(sketches(ctx, update)).rejects.toThrow('changed')
  expect((await sketches(ctx, read)).revision).toBe(2)
})
