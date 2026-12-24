import { randomUUID } from 'node:crypto'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { activity, file } from '../db/schema'
import {
  iconLimit,
  imageLimit,
  imageType,
  type IconRequest,
  type ImageRequest,
  type ImageType,
} from '../../lib/files'
import { titleKey } from '../../lib/docs'
import { publishChange } from './events'
import { checkProject } from './grants'
import { access, accessibleIds, currentSession, WorkspaceError, type Context } from './workspaces'

async function readImage(source: File, limit: number) {
  if (source.size > limit)
    throw new WorkspaceError(
      'This image is too large. The limit is ' +
        (limit < 1024 * 1024 ? limit / 1024 + ' KB.' : limit / 1024 / 1024 + ' MB.'),
    )
  const data = Buffer.from(await source.arrayBuffer())
  const type = imageType(data)
  if (!type) throw new WorkspaceError('Choose a PNG, JPEG, WebP or GIF image.')
  return { data, type }
}

export async function changeIcon(ctx: Context, input: IconRequest) {
  const { db } = ctx
  const { workspaceId, actor, canManage } = await access(ctx, input.workspaceId)
  if (!canManage) throw new WorkspaceError('Only owners and admins can change icons.')
  const projectId = input.projectId ?? null
  checkProject(db, workspaceId, input.projectId)
  const image = input.file && (await readImage(input.file, iconLimit))
  const now = new Date()
  db.transaction((tx) => {
    const previous = tx
      .delete(file)
      .where(
        and(
          eq(file.workspaceId, workspaceId),
          projectId ? eq(file.projectId, projectId) : isNull(file.projectId),
          eq(file.kind, 'icon'),
        ),
      )
      .returning({ id: file.id })
      .get()
    // A new ID also gives the icon a new address, so browsers can keep the old one forever.
    const id = image ? randomUUID() : null
    if (id && image)
      tx.insert(file)
        .values({
          id,
          workspaceId,
          projectId,
          kind: 'icon',
          ...image,
          createdBy: actor,
          createdAt: now,
        })
        .run()
    if (!id && !previous) return
    tx.insert(activity)
      .values({
        id: randomUUID(),
        workspaceId,
        actorId: actor,
        entityId: projectId ?? workspaceId,
        action: id ? 'set_icon' : 'remove_icon',
        source: 'ui',
        before: { icon: previous?.id ?? null },
        after: { icon: id },
        createdAt: now,
      })
      .run()
  })
  publishChange(db, workspaceId)
}

const extensions = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
} as const
// Browsers call every pasted image "image.png", so a taken name gets a number.
function freeName(upload: string, type: ImageType, taken: Set<string | null>) {
  const base =
    upload
      .replace(/\.[^.]*$/, '')
      // These characters break wikilinks or vault paths.
      .replace(/[\r\n\0/\\[\]:|#^]+/g, '-')
      .trim()
      .slice(0, 200)
      .trim() || 'image'
  let name = base + extensions[type]
  for (let n = 2; taken.has(titleKey(name)); n++) name = base + '-' + n + extensions[type]
  return name
}

export async function addImage(ctx: Context, input: ImageRequest) {
  const { db } = ctx
  const { projectId } = input
  const { workspaceId, actor } = await access(ctx, input.workspaceId)
  checkProject(db, workspaceId, projectId)
  const image = await readImage(input.file, imageLimit)
  const name = db.transaction((tx) => {
    const names = tx
      .select({ key: file.nameKey })
      .from(file)
      .where(
        and(
          eq(file.workspaceId, workspaceId),
          eq(file.projectId, projectId),
          eq(file.kind, 'image'),
        ),
      )
      .all()
    const name = freeName(input.file.name, image.type, new Set(names.map((row) => row.key)))
    const id = randomUUID()
    const createdAt = new Date()
    tx.insert(file)
      .values({
        id,
        workspaceId,
        projectId,
        kind: 'image',
        name,
        nameKey: titleKey(name),
        ...image,
        createdBy: actor,
        createdAt,
      })
      .run()
    tx.insert(activity)
      .values({
        id: randomUUID(),
        workspaceId,
        actorId: actor,
        entityId: id,
        action: 'add_image',
        source: 'ui',
        before: {},
        after: { projectId, name },
        createdAt,
      })
      .run()
    return name
  })
  publishChange(db, workspaceId)
  return { name }
}

// The workspace menu shows icons of every workspace the user belongs to, not only the active one.
export async function readFile(
  { auth, db, headers }: Pick<Context, 'auth' | 'db' | 'headers'>,
  id: string,
) {
  const session = await currentSession(auth, headers)
  if (!session) return
  return db
    .select({ name: file.name, type: file.type, data: file.data })
    .from(file)
    .where(and(inArray(file.workspaceId, accessibleIds(db, session.user.id)), eq(file.id, id)))
    .get()
}
