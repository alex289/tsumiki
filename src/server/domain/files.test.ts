import { and, eq } from 'drizzle-orm'
import { expect, test } from 'vitest'
import { cookies, testInstance } from '../auth/test-support'
import { activity, file, member } from '../db/schema'
import { iconLimit, iconRequest, imageLimit } from '../../lib/files'
import { cleanImage } from '../../lib/image'
import { jpeg, png, webp } from '../../lib/image-fixtures'
import { addImage, changeIcon, readFile } from './files'
import { projectAction, projectView } from './projects'
import { projectVault } from './vault'
import { accountView, workspaceAction, WorkspaceError } from './workspaces'

const stored = Buffer.from(cleanImage(png)!.data)
const image = (data: Uint8Array = png, type = 'image/png', name = 'image.png') =>
  new File([new Uint8Array(data)], name, { type })

async function setup() {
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
  const icons = async () => ({
    workspace: (await accountView(ctx)).account!.workspaces[0].icon,
    project: (await projectView(ctx, { workspaceId })).projects[0].icon,
  })
  return { ctx, other, workspaceId, projectId, icons }
}

test('workspace and project icons are independent, replaced and removed', async () => {
  const { ctx, workspaceId, projectId, icons } = await setup()
  expect(await icons()).toEqual({ workspace: null, project: null })
  await changeIcon(ctx, { workspaceId, file: image() })
  await changeIcon(ctx, { workspaceId, projectId, file: image() })
  const first = await icons()
  expect(first.workspace).toBeTruthy()
  expect(first.project).toBeTruthy()
  const content = { name: null, type: 'image/png', data: stored }
  expect(await readFile(ctx, first.project!)).toEqual(content)
  // A browser that has the file only asks for permission.
  expect(await readFile(ctx, first.project!, false)).toEqual({ ...content, data: null })

  // A replaced icon gets a new address, because the content of a file never changes.
  await changeIcon(ctx, { workspaceId, projectId, file: image() })
  const second = await icons()
  expect(second.workspace).toBe(first.workspace)
  expect(second.project).not.toBe(first.project)
  expect(await readFile(ctx, first.project!)).toBeUndefined()

  await changeIcon(ctx, { workspaceId })
  expect(await icons()).toEqual({ workspace: null, project: second.project })
  // Removing a missing icon changes nothing.
  await changeIcon(ctx, { workspaceId })
  const log = ctx.db.select().from(activity).where(eq(activity.entityId, workspaceId)).all()
  expect(log.map((entry) => entry.action)).toEqual(['set_icon', 'remove_icon'])
})

test('icons cannot be read or changed from another workspace', async () => {
  const { ctx, other, workspaceId, projectId, icons } = await setup()
  await changeIcon(ctx, { workspaceId, projectId, file: image() })
  const before = await icons()
  const own = (await accountView(other)).account!.active.id
  for (const request of [
    { workspaceId, file: image() },
    { workspaceId, projectId },
    { workspaceId: own, projectId, file: image() },
  ])
    await expect(changeIcon(other, request)).rejects.toThrow(WorkspaceError)
  expect(await readFile(other, before.project!)).toBeUndefined()
  expect(await readFile(other, before.project!, false)).toBeUndefined()
  expect(await readFile({ ...ctx, headers: new Headers() }, before.project!)).toBeUndefined()
  expect(await icons()).toEqual(before)
})

test('members see icons but only owners and admins change them', async () => {
  const { ctx, workspaceId, projectId, icons } = await setup()
  await changeIcon(ctx, { workspaceId, projectId, file: image() })
  ctx.db.update(member).set({ role: 'member' }).where(eq(member.organizationId, workspaceId)).run()
  for (const request of [
    { workspaceId, file: image() },
    { workspaceId, projectId },
  ])
    await expect(changeIcon(ctx, request)).rejects.toThrow('Only owners and admins')
  expect(await readFile(ctx, (await icons()).project!)).toBeDefined()
})

test('only small images are stored, with the type their content shows', async () => {
  const { ctx, workspaceId } = await setup()
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')
  await expect(changeIcon(ctx, { workspaceId, file: image(svg) })).rejects.toThrow('Choose a PNG')
  const large = Buffer.concat([png, Buffer.alloc(iconLimit)])
  await expect(changeIcon(ctx, { workspaceId, file: image(large) })).rejects.toThrow('too large')
  expect(ctx.db.select().from(file).all()).toEqual([])
  // Changes the width in the PNG header.
  const wide = png.slice()
  wide[18] = 0xff
  await expect(changeIcon(ctx, { workspaceId, file: image(wide) })).rejects.toThrow('256 pixels')
  expect(ctx.db.select().from(file).all()).toEqual([])
  await changeIcon(ctx, { workspaceId, file: image(webp, 'text/html') })
  expect(ctx.db.select().from(file).get()?.type).toBe('image/webp')
})

test('the request only accepts a file as the image', () => {
  expect(iconRequest.safeParse({ workspaceId: 'w', file: 'text' }).success).toBe(false)
  expect(iconRequest.safeParse({ workspaceId: 'w', file: image() }).success).toBe(true)
})

test('any member adds images, and taken or unsafe names are changed', async () => {
  const { ctx, workspaceId, projectId } = await setup()
  ctx.db.update(member).set({ role: 'member' }).where(eq(member.organizationId, workspaceId)).run()
  const scope = { workspaceId, projectId }
  const add = async (name: string, data: Uint8Array = png) =>
    (await addImage(ctx, { ...scope, file: image(data, 'image/png', name) })).name
  expect(await add('image.png')).toBe('image.png')
  expect(await add('IMAGE.PNG')).toBe('IMAGE-2.png')
  expect(await add('image.png')).toBe('image-3.png')
  expect(await add('a]]|b/..\\c#1.jpeg')).toBe('a-b-..-c-1.png')
  expect(await add('.png')).toBe('image-4.png')
  expect(await add('photo.png', Buffer.from(jpeg))).toBe('photo.jpg')
  const view = await projectView(ctx, { ...scope, docs: true })
  expect(view.images.map((row) => row.nameKey)).toContain('image-2.png')
  // Images do not count as icons.
  expect(view.projects[0].icon).toBeNull()
  expect((await projectView(ctx, scope)).images).toEqual([])
  expect(await readFile(ctx, view.images[0].id)).toMatchObject({
    type: 'image/png',
    data: stored,
  })
})

test('images are checked and stay inside their workspace', async () => {
  const { ctx, other, workspaceId, projectId } = await setup()
  const scope = { workspaceId, projectId }
  const own = (await accountView(other)).account!.active.id
  for (const target of [scope, { workspaceId: own, projectId }])
    await expect(addImage(other, { ...target, file: image() })).rejects.toThrow(WorkspaceError)
  const large = Buffer.concat([png, Buffer.alloc(imageLimit)])
  await expect(addImage(ctx, { ...scope, file: image(large) })).rejects.toThrow('10 MB')
  await expect(addImage(ctx, { ...scope, file: image(Buffer.from('<svg/>')) })).rejects.toThrow(
    'Choose a PNG',
  )
  // Changes the size in the PNG header to 65,536 by 65,536 pixels.
  const huge = png.slice()
  huge[17] = huge[21] = 1
  await expect(addImage(ctx, { ...scope, file: image(huge) })).rejects.toThrow('64 megapixels')
  expect(ctx.db.select().from(file).all()).toEqual([])
  await addImage(ctx, { ...scope, file: image() })
  const { id } = ctx.db.select().from(file).get()!
  expect(await readFile(ctx, id)).toBeDefined()
  expect(await readFile(other, id)).toBeUndefined()
})

test('long names keep whole characters', async () => {
  const { ctx, workspaceId, projectId } = await setup()
  const add = () =>
    addImage(ctx, {
      workspaceId,
      projectId,
      file: image(png, 'image/png', 'a'.repeat(199) + '🏖️.png'),
    })
  expect(await add()).toEqual({ name: 'a'.repeat(199) + '.png' })
  expect(await add()).toEqual({ name: 'a'.repeat(199) + '-2.png' })
})

test('lists of images do not read the images', async () => {
  const { ctx, workspaceId, projectId } = await setup()
  const columns = { id: file.id, key: file.nameKey, name: file.name, parentId: file.parentId }
  const query = ctx.db
    .select(columns)
    .from(file)
    .where(
      and(eq(file.workspaceId, workspaceId), eq(file.projectId, projectId), eq(file.kind, 'image')),
    )
    .toSQL()
  const plan = ctx.db.$client.prepare('explain query plan ' + query.sql).all(...query.params)
  expect(JSON.stringify(plan)).toContain('USING COVERING INDEX file_list')
})

test('files stop at the storage limit of their workspace', async () => {
  const { ctx, workspaceId, projectId } = await setup()
  const scope = { workspaceId, projectId }
  const limited = { ...ctx, env: { ...ctx.env, TSUMIKI_WORKSPACE_STORAGE_MB: 1 } }
  await addImage(ctx, { ...scope, file: image() })
  // Fill the workspace up to the last byte that still leaves room for one more image.
  ctx.db
    .update(file)
    .set({ data: Buffer.alloc(1024 * 1024 - stored.length) })
    .run()
  await addImage(limited, { ...scope, file: image() })
  await expect(addImage(limited, { ...scope, file: image() })).rejects.toThrow('limit of 1 MB')
  await expect(changeIcon(limited, { ...scope, file: image() })).rejects.toThrow('limit of 1 MB')
  const entries = [{ kind: 'image' as const, name: 'more.png', dirs: [], file: 'a' }]
  await expect(
    projectVault(limited, { ...scope, entries }, new Map([['a', image()]])),
  ).rejects.toThrow('limit of 1 MB')
  expect(ctx.db.select().from(file).all()).toHaveLength(2)

  // Every workspace has its own limit.
  await workspaceAction(ctx, { action: 'create', name: 'Team' })
  const team = (await accountView(ctx)).account!.active.id
  await changeIcon(limited, { workspaceId: team, file: image() })
  expect(ctx.db.select().from(file).all()).toHaveLength(3)
})
