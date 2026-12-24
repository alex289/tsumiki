import { eq } from 'drizzle-orm'
import { expect, test } from 'vitest'
import { cookies, testInstance } from '../auth/test-support'
import { activity, file, member } from '../db/schema'
import { iconLimit, iconRequest } from '../../lib/files'
import { cleanImage } from '../../lib/image'
import { png, webp } from '../../lib/image-fixtures'
import { changeIcon, readFile } from './files'
import { projectAction, projectView } from './projects'
import { accountView, WorkspaceError } from './workspaces'

const stored = Buffer.from(cleanImage(png)!.data)
const image = (data: Uint8Array = png, type = 'image/png') =>
  new File([new Uint8Array(data)], 'icon', { type })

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
  expect(await readFile(ctx, first.project!)).toEqual({ type: 'image/png', data: stored })
  // A browser that has the file only asks for permission.
  expect(await readFile(ctx, first.project!, false)).toEqual({ type: 'image/png', data: null })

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
