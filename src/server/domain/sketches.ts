import { randomUUID } from 'node:crypto'
import { eq, and } from 'drizzle-orm'
import { sketch, doc, activity } from '../db/schema'
import { type Context, WorkspaceError, access } from './workspaces'
import { cleanDrawing, drawingSize } from './drawing'
import { reserveStorage } from './files'
import { checkProject } from './grants'
import { publishChange } from './events'
import type { SketchRequest } from '../../lib/sketch'
import { titleKey } from '../../lib/docs'

export async function sketches(ctx: Context, input: SketchRequest) {
  const { db } = ctx
  const { workspaceId, actor } = await access(ctx, input.workspaceId)
  const { projectId } = input
  checkProject(db, workspaceId, projectId)
  const scope = and(eq(sketch.workspaceId, workspaceId), eq(sketch.projectId, projectId))
  const previous =
    input.action === 'create'
      ? undefined
      : db
          .select()
          .from(sketch)
          .where(and(scope, eq(sketch.id, input.id)))
          .get()
  if (input.action !== 'create' && !previous) throw new WorkspaceError('Sketch unavailable.')
  if (input.action === 'read') return previous!
  if (input.action === 'save' && input.revision !== previous?.revision)
    throw new WorkspaceError('This sketch has changed. Reopen it before saving.')
  const drawing = cleanDrawing(input)
  const now = new Date()
  const result = db.transaction((tx) => {
    const added = drawingSize(drawing) - (previous ? drawingSize(previous) : 0)
    reserveStorage(tx, ctx.env, workspaceId, added)
    const revision = (previous?.revision ?? 0) + 1
    const values = {
      ...drawing,
      updatedBy: actor,
      updatedAt: now,
      revision,
    }
    const id = previous?.id ?? randomUUID()
    if (input.action === 'create') {
      const { name, parentId } = input
      if (
        parentId &&
        !tx
          .select()
          .from(doc)
          .where(
            and(
              eq(doc.workspaceId, workspaceId),
              eq(doc.projectId, projectId),
              eq(doc.kind, 'folder'),
              eq(doc.id, parentId),
            ),
          )
          .get()
      )
        throw new WorkspaceError('Folder unavailable.')
      const nameKey = titleKey(name)
      if (
        tx
          .select({ id: sketch.id })
          .from(sketch)
          .where(and(scope, eq(sketch.nameKey, nameKey)))
          .get()
      )
        throw new WorkspaceError('Use a unique sketch name in this project.')
      tx.insert(sketch)
        .values({ id, workspaceId, projectId, parentId, name, nameKey, ...values })
        .run()
    } else
      tx.update(sketch)
        .set(values)
        .where(and(scope, eq(sketch.id, id)))
        .run()
    tx.insert(activity)
      .values({
        id: randomUUID(),
        workspaceId,
        actorId: actor,
        entityId: id,
        action: input.action + '_sketch',
        source: 'ui',
        before: {},
        after: { projectId, revision: String(revision) },
        createdAt: now,
      })
      .run()
    return tx
      .select()
      .from(sketch)
      .where(and(scope, eq(sketch.id, id)))
      .get()!
  })
  publishChange(db, workspaceId)
  return result
}
