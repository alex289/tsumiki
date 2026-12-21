import { test, expect } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import LZString from 'lz-string'
import { projectVault } from './vault'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, WorkspaceError } from './workspaces'
import { projectAction, projectView } from './projects'
import { packVault, unpackVault } from '../../lib/zip'
import type { VaultEntry } from '../../lib/vault'

const scene = '{"type":"excalidraw","version":2,"elements":[]}'
const svg = '<svg></svg>'
const entries: VaultEntry[] = [
  { kind: 'folder', dirs: [], name: 'Notes' },
  { kind: 'folder', dirs: ['Notes'], name: 'Empty' },
  { kind: 'doc', dirs: [], name: 'Hello', body: '[[Plan]]' },
  { kind: 'doc', dirs: ['Notes'], name: 'Plan', body: '![[Map.excalidraw]]\n\nΔ' },
  { kind: 'sketch', name: 'Map.excalidraw', dirs: ['Notes'], scene, svg },
]
const preview = async () => svg
test('ZIP preserves folders, Markdown and plugin scenes, including compressed drawings', async () => {
  expect(await unpackVault(packVault(entries), preview)).toEqual(entries)
  const body =
    '---\nexcalidraw-plugin: parsed\n---\n## Drawing\n```compressed-json\n' +
    LZString.compressToBase64(scene) +
    '\n```'
  expect(await unpackVault(zipSync({ 'Notes/Map.excalidraw.md': strToU8(body) }), preview)).toEqual(
    [entries[4]],
  )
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
  await projectVault(ctx, { ...scope, entries })
  const exported = await projectVault(ctx, scope)
  expect(exported).toEqual(expect.arrayContaining(entries))
  const library = (await projectView(ctx, { ...scope, docs: true })).library!
  const docId = library.nodes.find((n) => n.title === 'Plan')!.id
  expect((await projectView(ctx, { ...scope, docs: true, docId })).backlinks).toHaveLength(1)
  for (const data of [scope, { ...scope, entries }])
    await expect(projectVault(other, data)).rejects.toThrow(WorkspaceError)
  await expect(
    projectVault(ctx, {
      ...scope,
      entries: [
        { kind: 'doc', name: 'New', dirs: [], body: '' },
        { kind: 'doc', name: 'plan', dirs: [], body: '' },
      ],
    }),
  ).rejects.toThrow('conflict')
  expect(await projectVault(ctx, scope)).toEqual(exported)
})
