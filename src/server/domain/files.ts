import { randomUUID } from 'node:crypto'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { activity, file } from '../db/schema'
import { iconLimit, type IconRequest, type imageTypes } from '../../lib/files'
import { publishChange } from './events'
import { checkProject } from './grants'
import { access, accessibleIds, currentSession, WorkspaceError, type Context } from './workspaces'

// The browser serves an image with the type found here, so the name and type of an upload do not
// count.
function imageType(data: Buffer): (typeof imageTypes)[number] {
  const starts = (text: string, at = 0) =>
    data.subarray(at, at + text.length).equals(Buffer.from(text, 'latin1'))
  if (starts('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (starts('\xff\xd8\xff')) return 'image/jpeg'
  if (starts('GIF87a') || starts('GIF89a')) return 'image/gif'
  if (starts('RIFF') && starts('WEBP', 8)) return 'image/webp'
  throw new WorkspaceError('Choose a PNG, JPEG, WebP or GIF image.')
}

export async function changeIcon(ctx: Context, input: IconRequest) {
  const { db } = ctx
  const { workspaceId, actor, canManage } = await access(ctx, input.workspaceId)
  if (!canManage) throw new WorkspaceError('Only owners and admins can change icons.')
  const projectId = input.projectId ?? null
  checkProject(db, workspaceId, input.projectId)
  if (input.file && input.file.size > iconLimit)
    throw new WorkspaceError('This icon is too large. Choose a smaller image.')
  const data = input.file && Buffer.from(await input.file.arrayBuffer())
  const type = data && imageType(data)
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
    const id = data ? randomUUID() : null
    if (id && data && type)
      tx.insert(file)
        .values({
          id,
          workspaceId,
          projectId,
          kind: 'icon',
          type,
          data,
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
) {
  const session = await currentSession(auth, headers)
  if (!session) return
  return db
    .select({ type: file.type, data: file.data })
    .from(file)
    .where(and(inArray(file.workspaceId, accessibleIds(db, session.user.id)), eq(file.id, id)))
    .get()
}
