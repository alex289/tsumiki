import { randomUUID } from 'node:crypto'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { activity, file } from '../db/schema'
import { iconLimit, iconSize, type IconRequest } from '../../lib/files'
import { cleanImage } from '../../lib/image'
import { publishChange } from './events'
import { checkProject } from './grants'
import { access, accessibleIds, currentSession, WorkspaceError, type Context } from './workspaces'

async function readImage(source: File, limit: number) {
  if (source.size > limit)
    throw new WorkspaceError('This image is too large. The limit is ' + limit / 1024 + ' KB.')
  const image = cleanImage(new Uint8Array(await source.arrayBuffer()))
  if (!image) throw new WorkspaceError('Choose a PNG, JPEG, WebP or GIF image.')
  return image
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
    .select({ type: file.type, data: content ? file.data : sql<null>`null` })
    .from(file)
    .where(and(inArray(file.workspaceId, accessibleIds(db, session.user.id)), eq(file.id, id)))
    .get()
}
