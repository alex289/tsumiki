import { randomUUID } from 'node:crypto'
import { and, eq, or, isNull } from 'drizzle-orm'
import { savedView, status, member, label } from '../db/schema'
import type { Database } from '../auth/registration'
import { access, type ProjectAccess, type Context, WorkspaceError } from './workspaces'
import { publishChange } from './events'
import { checkProject } from './grants'
import type { ViewCommand } from '../../lib/views'
import { titleKey } from '../../lib/docs'

export function projectViews(
  db: Database,
  { workspaceId, actor }: ProjectAccess,
  projectId: string,
) {
  return db
    .select()
    .from(savedView)
    .where(
      and(
        eq(savedView.workspaceId, workspaceId),
        eq(savedView.projectId, projectId),
        or(isNull(savedView.userId), eq(savedView.userId, actor)),
      ),
    )
    .orderBy(savedView.name)
    .all()
}
export async function changeView(ctx: Context, input: ViewCommand) {
  const { workspaceId, projectId } = input
  const { db } = ctx
  const grant = await access(ctx, workspaceId)
  checkProject(db, workspaceId, projectId)
  const rows = projectViews(db, grant, projectId)
  const row = rows.find((v) => v.id === input.id)
  if (input.id && !row) throw new WorkspaceError('View unavailable.')
  const shared = row ? row.userId === null : input.action === 'save' && input.shared
  if (shared && !grant.canManage)
    throw new WorkspaceError('Only owners and admins can manage shared views.')
  const userId = shared ? null : grant.actor
  const id = row?.id ?? randomUUID()
  const scope = and(
    eq(savedView.workspaceId, workspaceId),
    eq(savedView.projectId, projectId),
    eq(savedView.id, id),
    userId ? eq(savedView.userId, userId) : isNull(savedView.userId),
  )
  if (input.action === 'delete') db.delete(savedView).where(scope).run()
  else {
    const { name, filters, mode } = input
    if (rows.some((v) => v.id !== id && v.userId === userId && titleKey(v.name) === titleKey(name)))
      throw new WorkspaceError('Choose a unique view name.')
    if (
      filters.status &&
      !db
        .select()
        .from(status)
        .where(
          and(
            eq(status.workspaceId, workspaceId),
            eq(status.projectId, projectId),
            eq(status.id, filters.status),
          ),
        )
        .get()
    )
      throw new WorkspaceError('Status unavailable.')
    if (
      filters.label &&
      !db
        .select()
        .from(label)
        .where(
          and(
            eq(label.workspaceId, workspaceId),
            or(isNull(label.projectId), eq(label.projectId, projectId)),
            eq(label.id, filters.label),
          ),
        )
        .get()
    )
      throw new WorkspaceError('Label unavailable.')
    if (
      filters.assignee &&
      filters.assignee !== 'unassigned' &&
      !db
        .select()
        .from(member)
        .where(and(eq(member.organizationId, workspaceId), eq(member.userId, filters.assignee)))
        .get()
    )
      throw new WorkspaceError('Member unavailable.')
    if (row) db.update(savedView).set({ name, filters, mode }).where(scope).run()
    else
      db.insert(savedView).values({ id, workspaceId, projectId, userId, name, filters, mode }).run()
  }
  publishChange(db, workspaceId)
  return id
}
