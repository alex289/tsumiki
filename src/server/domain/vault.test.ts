import { test, expect } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import LZString from 'lz-string'
import { projectVault } from './vault'
import { readFile } from './files'
import { imageLimit } from '../../lib/files'
import { cleanImage } from '../../lib/image'
import { png } from '../../lib/image-fixtures'
import { activity, file } from '../db/schema'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, WorkspaceError } from './workspaces'
import { projectAction, projectView } from './projects'
import { packVault, unpackVault } from '../../lib/zip'
import { vaultRequest, type VaultEntry } from '../../lib/vault'

const scene = '{"type":"excalidraw","version":2,"elements":[]}'
const svg = '<svg></svg>'
const entries: VaultEntry[] = [
  { kind: 'folder', dirs: [], name: 'Notes' },
  { kind: 'folder', dirs: ['Notes'], name: 'Empty' },
  { kind: 'doc', dirs: [], name: 'Hello', body: '[[Plan]]' },
  { kind: 'doc', dirs: ['Notes'], name: 'Plan', body: '![[Map.excalidraw]]\n\nΔ' },
  { kind: 'sketch', name: 'Map.excalidraw', dirs: ['Notes'], scene, svg },
  { kind: 'image', name: 'Photo.png', dirs: ['Notes'], file: 'image-0' },
]
const clean = cleanImage(png)!.data
const images = new Map([['image-0', clean]])
const uploads = new Map([['image-0', new Blob([clean])]])
const preview = async () => svg
test('ZIP preserves folders, Markdown and plugin scenes, including compressed drawings', async () => {
  expect(await unpackVault(packVault(entries, images), preview)).toEqual({
    entries,
    images,
    skipped: [],
  })
  expect(() => packVault(entries)).toThrow('Missing image')
  const body =
    '---\nexcalidraw-plugin: parsed\n---\n## Drawing\n```compressed-json\n' +
    LZString.compressToBase64(scene) +
    '\n```'
  const compressed = zipSync({ 'Notes/Map.excalidraw.md': strToU8(body) })
  expect((await unpackVault(compressed, preview)).entries).toEqual([entries[4]])
  await expect(
    unpackVault(zipSync({ '../escaped.md': strToU8('body') }), preview),
  ).rejects.toThrow()
})
test('vault imports rebuild links, reject all conflicting changes and enforce workspace membership', async () => {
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
  const isImage = (entry: VaultEntry) => entry.kind === 'image'
  // A missing or unreadable image stops the import before anything is stored.
  const damaged = new Map([['image-0', new Blob(['text'])]])
  await expect(projectVault(ctx, { ...scope, entries }, damaged)).rejects.toThrow('Photo.png')
  expect(await projectVault(ctx, scope)).toEqual([])
  await projectVault(ctx, { ...scope, entries }, uploads)
  const exported = await projectVault(ctx, scope)
  expect(exported).toEqual(expect.arrayContaining(entries.filter((entry) => !isImage(entry))))
  const image = exported.find(isImage)
  expect(image).toMatchObject({ name: 'Photo.png', dirs: ['Notes'] })
  const stored = await readFile(ctx, image?.kind === 'image' ? image.file : '')
  expect(stored).toMatchObject({ name: 'Photo.png', type: 'image/png', data: Buffer.from(clean) })
  const library = (await projectView(ctx, { ...scope, docs: true })).library!
  const docId = library.nodes.find((n) => n.title === 'Plan')!.id
  expect((await projectView(ctx, { ...scope, docs: true, docId })).backlinks).toHaveLength(1)
  for (const data of [scope, { ...scope, entries }])
    await expect(projectVault(other, data, uploads)).rejects.toThrow(WorkspaceError)
  await expect(
    projectVault(ctx, {
      ...scope,
      entries: [
        { kind: 'doc', name: 'New', dirs: [], body: '' },
        { kind: 'doc', name: 'plan', dirs: [], body: '' },
      ],
    }),
  ).rejects.toThrow('conflict')
  const sameImage: VaultEntry = { kind: 'image', name: 'photo.PNG', dirs: [], file: 'image-0' }
  await expect(projectVault(ctx, { ...scope, entries: [sameImage] }, uploads)).rejects.toThrow(
    'conflict',
  )
  expect(await projectVault(ctx, scope)).toEqual(exported)
})
test('unreadable images, other attachments and tool metadata in a real vault are skipped', async () => {
  const binary = new Uint8Array([0x89, 0x50, 0xff, 0xfe])
  const large = new Uint8Array(imageLimit + 1)
  large.set(png)
  const files = {
    'Hello.md': strToU8('Hi'),
    'image.png': binary,
    'large.png': large,
    'Paper.pdf': binary,
    '.trash/old.png': png,
    // Browsers name repeated downloads like this.
    'chart[1].png': png,
    'Old [x]/': new Uint8Array(),
    'Old [x]/Shot.png': png,
    '.obsidian/app.json': strToU8('{}'),
    '.trash/Old.md': strToU8('old'),
    '__MACOSX/._Hello.md': binary,
  }
  expect(await unpackVault(zipSync(files), preview)).toEqual({
    entries: [{ kind: 'doc', dirs: [], name: 'Hello', body: 'Hi' }],
    images: new Map(),
    skipped: ['image.png', 'large.png', 'chart[1].png', 'Old [x]/', 'Old [x]/Shot.png'],
  })
  await expect(unpackVault(zipSync({ 'image.png': png }), preview)).rejects.toThrow('No Markdown')
})

test('vault requests limit the folder depth before any path is built', () => {
  const request = (depth: number) => ({
    workspaceId: 'w',
    projectId: 'p',
    entries: [{ kind: 'folder', name: 'a', dirs: Array(depth).fill('a') }],
  })
  expect(vaultRequest.safeParse(request(64)).success).toBe(true)
  expect(vaultRequest.safeParse(request(65)).success).toBe(false)
})

test('a vault with an excessive total of folder paths is refused', () => {
  const long = 'x'.repeat(250)
  const deep = Array.from({ length: 200 }, (_, n) => ({
    kind: 'folder' as const,
    name: 'a',
    dirs: Array.from({ length: 64 }, () => n + long),
  }))
  expect(() => packVault(deep)).toThrow('nested too deeply')
})

test('every image of an import needs its own upload', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('user@example.org')) }
  const workspaceId = (await accountView(ctx)).account!.active.id
  const projectId = await projectAction(ctx, workspaceId, {
    action: 'project',
    name: 'Site',
    key: 'WEB',
    effortMode: 'points',
  })
  const image = (name: string, key: string): VaultEntry => ({
    kind: 'image',
    name,
    dirs: [],
    file: key,
  })
  const upload = new Blob([clean])
  const before = ctx.db.select().from(activity).all().length
  for (const [entries, files] of [
    // One upload for many entries would let a small request fill the disk.
    [[image('a.png', 'x'), image('b.png', 'x')], ['x']],
    [[image('a.png', 'x'), image('b.png', 'y')], ['x']],
    [[image('a.png', 'x')], ['y']],
    [[image('a.png', 'x')], ['x', 'y']],
    [[], ['x']],
  ] as const)
    await expect(
      projectVault(
        ctx,
        { workspaceId, projectId, entries: [...entries] },
        new Map(files.map((key) => [key, upload])),
      ),
    ).rejects.toThrow(WorkspaceError)
  expect(ctx.db.select().from(file).all()).toEqual([])
  expect(ctx.db.select().from(activity).all()).toHaveLength(before)
})
