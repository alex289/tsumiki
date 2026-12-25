import { randomUUID } from 'node:crypto'
import { eq, and } from 'drizzle-orm'
import { activity, doc, file, sketch } from '../db/schema'
import { cleanDrawing, drawingSize } from './drawing'
import { readImage, reserveStorage } from './files'
import { access, type Context, WorkspaceError } from './workspaces'
import { checkProject } from './grants'
import { publishChange } from './events'
import { indexLinks } from './wiki'
import { titleKey } from '../../lib/docs'
import { checkEntries, vaultEntry, type VaultEntry, type VaultRequest } from '../../lib/vault'

// Every image entry needs its own upload. Otherwise a small request could store one file many times.
async function readUploads(entries: VaultEntry[], uploads: ReadonlyMap<string, Blob>) {
  const contents = new Map<string, NonNullable<Awaited<ReturnType<typeof readImage>>>>()
  const images = entries.filter((entry) => entry.kind === 'image')
  const keys = new Set(images.map((entry) => entry.file))
  if (keys.size !== images.length || keys.size !== uploads.size)
    throw new WorkspaceError('The images do not match the vault entries.')
  for (const { file, name } of images) {
    const upload = uploads.get(file)
    if (!upload) throw new WorkspaceError('The image ' + name + ' is missing.')
    try {
      contents.set(file, await readImage(upload))
    } catch {
      throw new WorkspaceError('Cannot store the image ' + name + '.')
    }
  }
  return contents
}

export async function projectVault(
  ctx: Context,
  { workspaceId, projectId, entries }: VaultRequest,
  uploads: ReadonlyMap<string, Blob> = new Map(),
) {
  const { db } = ctx
  const { actor } = await access(ctx, workspaceId)
  checkProject(db, workspaceId, projectId)
  const contents = await readUploads(entries ?? [], uploads)
  const nodes = db
    .select()
    .from(doc)
    .where(and(eq(doc.workspaceId, workspaceId), eq(doc.projectId, projectId)))
    .all()
  const sketches = db
    .select()
    .from(sketch)
    .where(and(eq(sketch.workspaceId, workspaceId), eq(sketch.projectId, projectId)))
    .all()
  const images = db
    .select({ id: file.id, name: file.name, parentId: file.parentId })
    .from(file)
    .where(
      and(eq(file.workspaceId, workspaceId), eq(file.projectId, projectId), eq(file.kind, 'image')),
    )
    .all()
  const folders = new Map(nodes.filter((n) => n.kind === 'folder').map((n) => [n.id, n]))
  function parents(id: string | null) {
    const dirs: string[] = []
    while (id) {
      const folder = folders.get(id)
      if (!folder || dirs.length >= folders.size) throw new WorkspaceError('Invalid folder tree.')
      dirs.unshift(folder.title)
      id = folder.parentId
    }
    return dirs
  }
  const existing: VaultEntry[] = [
    ...nodes.map(
      (node) =>
        ({
          kind: node.kind,
          name: node.title,
          dirs: parents(node.parentId),
          ...(node.kind === 'doc' ? { body: node.body } : {}),
        }) as VaultEntry,
    ),
    ...sketches.map(({ name, parentId, scene, svg }) => ({
      kind: 'sketch' as const,
      name,
      dirs: parents(parentId),
      scene,
      svg,
    })),
    ...images.map(({ id, name, parentId }) => ({
      kind: 'image' as const,
      name: name!,
      dirs: parents(parentId),
      file: id,
    })),
  ]
  if (!entries && existing.some((item) => !vaultEntry.safeParse(item).success))
    throw new WorkspaceError('Rename items containing invalid file or folder names before export.')
  const paths = new Map(
    Array.from(folders.values(), (node) => [
      titleKey([...parents(node.parentId), node.title].join('/')),
      node.id,
    ]),
  )
  try {
    checkEntries(
      existing.concat(
        entries?.filter(
          (item) =>
            item.kind !== 'folder' || !paths.has(titleKey([...item.dirs, item.name].join('/'))),
        ) ?? [],
      ),
    )
    if (entries) checkEntries(entries)
  } catch (error) {
    throw new WorkspaceError(error instanceof Error ? error.message : 'Conflicting vault entries.')
  }
  if (!entries) return existing
  const drawings = new Map(
    entries.flatMap((entry) => (entry.kind === 'sketch' ? [[entry, cleanDrawing(entry)]] : [])),
  )
  db.transaction((tx) => {
    let size = 0
    for (const { data } of contents.values()) size += data.length
    for (const drawing of drawings.values()) size += drawingSize(drawing)
    reserveStorage(tx, ctx.env, workspaceId, size)
    const now = new Date()
    const base = { workspaceId, projectId, updatedBy: actor, updatedAt: now }
    for (const entry of entries) {
      let parentId: string | null = null
      const path: string[] = []
      for (const title of entry.kind === 'folder' ? [...entry.dirs, entry.name] : entry.dirs) {
        path.push(title)
        const key = titleKey(path.join('/'))
        let id = paths.get(key)
        if (!id) {
          id = randomUUID()
          tx.insert(doc)
            .values({
              ...base,
              id,
              title,
              titleKey: titleKey(title),
              parentId,
              kind: 'folder',
              createdAt: now,
            })
            .run()
          paths.set(key, id)
        }
        parentId = id
      }
      const id = randomUUID()
      if (entry.kind === 'doc') {
        tx.insert(doc)
          .values({
            ...base,
            id,
            title: entry.name,
            titleKey: titleKey(entry.name),
            parentId,
            kind: 'doc',
            body: entry.body,
            createdAt: now,
          })
          .run()
        indexLinks(tx, workspaceId, projectId, 'doc', id, entry.body)
      } else if (entry.kind === 'sketch') {
        tx.insert(sketch)
          .values({
            ...base,
            id,
            name: entry.name,
            nameKey: titleKey(entry.name),
            ...drawings.get(entry)!,
            parentId,
          })
          .run()
      } else if (entry.kind === 'image') {
        const { type, data } = contents.get(entry.file)!
        tx.insert(file)
          .values({
            id,
            workspaceId,
            projectId,
            parentId,
            kind: 'image',
            name: entry.name,
            nameKey: titleKey(entry.name),
            type,
            data: Buffer.from(data),
            createdBy: actor,
            createdAt: now,
          })
          .run()
      }
    }
    tx.insert(activity)
      .values({
        id: randomUUID(),
        workspaceId,
        actorId: actor,
        entityId: projectId,
        action: 'import_vault',
        source: 'ui',
        before: {},
        after: { entries: String(entries.length) },
        createdAt: now,
      })
      .run()
  })
  publishChange(db, workspaceId)
  return []
}
