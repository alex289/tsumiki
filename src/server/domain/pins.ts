import { randomUUID } from 'node:crypto'
import { and, eq, isNull, or } from 'drizzle-orm'
import { doc, pin, savedView } from '../db/schema'
import type { Database } from '../auth/registration'
import type { PinCommand } from '../../lib/project'
import { publishChange } from './events'
import { access, WorkspaceError, type Context, type ProjectAccess } from './workspaces'

export function pinView(db: Database, { workspaceId, actor }: ProjectAccess) {
  const scope = and(eq(pin.workspaceId, workspaceId), eq(pin.userId, actor))
  const views = db
    .select({
      id: pin.id,
      createdAt: pin.createdAt,
      targetId: savedView.id,
      projectId: savedView.projectId,
      title: savedView.name,
      mode: savedView.mode,
    })
    .from(pin)
    .innerJoin(savedView, and(eq(savedView.id, pin.viewId), eq(savedView.workspaceId, workspaceId)))
    .where(and(scope, or(isNull(savedView.userId), eq(savedView.userId, actor))))
    .all()
  const docs = db
    .select({
      id: pin.id,
      createdAt: pin.createdAt,
      targetId: doc.id,
      projectId: doc.projectId,
      title: doc.title,
    })
    .from(pin)
    .innerJoin(doc, and(eq(doc.id, pin.docId), eq(doc.workspaceId, workspaceId)))
    .where(scope)
    .all()
  return [
    ...views.map((row) => ({ ...row, kind: 'view' as const })),
    ...docs.map((row) => ({ ...row, kind: 'doc' as const, mode: null })),
  ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
}

export async function changePin(ctx: Context, workspaceId: string, command: PinCommand) {
  const { db } = ctx
  const { actor } = await access(ctx, workspaceId)
  const { kind, targetId, pinned } = command
  const target = kind === 'view' ? pin.viewId : pin.docId
  if (!pinned)
    db.delete(pin)
      .where(and(eq(pin.workspaceId, workspaceId), eq(pin.userId, actor), eq(target, targetId)))
      .run()
  else {
    const visible =
      kind === 'view'
        ? db
            .select({ id: savedView.id })
            .from(savedView)
            .where(
              and(
                eq(savedView.workspaceId, workspaceId),
                eq(savedView.id, targetId),
                or(isNull(savedView.userId), eq(savedView.userId, actor)),
              ),
            )
            .get()
        : db
            .select({ id: doc.id })
            .from(doc)
            .where(and(eq(doc.workspaceId, workspaceId), eq(doc.id, targetId), eq(doc.kind, 'doc')))
            .get()
    if (!visible) throw new WorkspaceError('This item is no longer available.')
    db.insert(pin)
      .values({
        id: randomUUID(),
        workspaceId,
        userId: actor,
        viewId: kind === 'view' ? targetId : null,
        docId: kind === 'doc' ? targetId : null,
        createdAt: new Date(),
      })
      .onConflictDoNothing()
      .run()
  }
  publishChange(db, workspaceId)
}
