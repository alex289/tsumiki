import { randomUUID } from 'node:crypto'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { activity, file, sketch } from '../db/schema'
import {
  iconLimit,
  iconSize,
  imageLimit,
  imagePixels,
  type IconRequest,
  type ImageRequest,
  type ImageType,
} from '../../lib/files'
import { cleanImage } from '../../lib/image'
import { titleKey } from '../../lib/docs'
import type { Tx } from './issues'
import { publishChange } from './events'
import { checkProject } from './grants'
import { access, accessibleIds, currentSession, WorkspaceError, type Context } from './workspaces'

export async function readImage(source: Blob, limit = imageLimit) {
  if (source.size > limit)
    throw new WorkspaceError(
      'This image is too large. The limit is ' +
        (limit < 1024 * 1024 ? limit / 1024 + ' KB.' : limit / 1024 / 1024 + ' MB.'),
    )
  const image = cleanImage(new Uint8Array(await source.arrayBuffer()))
  if (!image) throw new WorkspaceError('Choose a PNG, JPEG, WebP or GIF image.')
  if (image.width * image.height > imagePixels)
    throw new WorkspaceError(
      'This image has too many pixels. The limit is ' + imagePixels / 1e6 + ' megapixels.',
    )
  return image
}

// Counts the files and sketches of a workspace. SQLite knows their sizes without reading them.
// Drizzle returns raw integer expressions as bigint, so they need mapWith(Number).
export function reserveStorage(
  tx: Tx,
  { TSUMIKI_WORKSPACE_STORAGE_MB: limit }: Context['env'],
  workspaceId: string,
  added: number,
) {
  const files = tx
    .select({ size: sql`coalesce(sum(length(${file.data})), 0)`.mapWith(Number) })
    .from(file)
    .where(eq(file.workspaceId, workspaceId))
    .get()!.size
  const sketches = tx
    .select({
      size: sql`coalesce(sum(octet_length(${sketch.scene}) + octet_length(${sketch.svg})), 0)`.mapWith(
        Number,
      ),
    })
    .from(sketch)
    .where(eq(sketch.workspaceId, workspaceId))
    .get()!.size
  // Making something smaller is always possible, also after the limit was lowered.
  if (added > 0 && files + sketches + added > limit * 1024 * 1024)
    throw new WorkspaceError(
      'This workspace has reached its storage limit of ' +
        limit +
        ' MB. The administrator of this server can raise it.',
    )
}

export async function changeIcon(ctx: Context, input: IconRequest) {
  const { db } = ctx
  const { workspaceId, actor, canManage } = await access(ctx, input.workspaceId)
  if (!canManage) throw new WorkspaceError('Only owners and admins can change icons.')
  const projectId = input.projectId ?? null
  checkProject(db, workspaceId, input.projectId)
  const image = input.file && (await readImage(input.file, iconLimit))
  // The browser scales icons down. A larger one would slow down every page that shows it.
  if (image && Math.max(image.width, image.height) > iconSize)
    throw new WorkspaceError('An icon can be at most ' + iconSize + ' pixels wide and high.')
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
    if (image) reserveStorage(tx, ctx.env, workspaceId, image.data.length)
    const id = image ? randomUUID() : null
    if (id && image)
      tx.insert(file)
        .values({
          id,
          workspaceId,
          projectId,
          kind: 'icon',
          type: image.type,
          data: Buffer.from(image.data),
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
      // The cut can split an emoji, and half of one is stored as another character.
      .replace(/[\ud800-\udbff]$/, '')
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
  const image = await readImage(input.file)
  const name = db.transaction((tx) => {
    reserveStorage(tx, ctx.env, workspaceId, image.data.length)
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
        type: image.type,
        data: Buffer.from(image.data),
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
  // Without the content, this only checks that the user may still see the file.
  content = true,
) {
  const session = await currentSession(auth, headers)
  if (!session) return
  return db
    .select({
      // The name is stored behind the content, so SQLite would read both.
      name: content ? file.name : sql<null>`null`,
      type: file.type,
      data: content ? file.data : sql<null>`null`,
    })
    .from(file)
    .where(and(inArray(file.workspaceId, accessibleIds(db, session.user.id)), eq(file.id, id)))
    .get()
}
