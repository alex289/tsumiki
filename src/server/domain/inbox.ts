import { and, eq, inArray, desc, isNull, count } from 'drizzle-orm'
import { issue, project, user, notification } from '../db/schema'
import type { Database } from '../auth/registration'
import { accessibleIds, WorkspaceError, type Context } from './workspaces'
import { access, type ProjectAccess } from './workspaces'
import type { InboxCommand } from '../../lib/project'
import { publishChange } from './events'

function recipient(db: Database, grant: ProjectAccess) {
  return and(
    eq(notification.userId, grant.actor),
    inArray(notification.workspaceId, accessibleIds(db, grant.actor)),
  )
}
export function inboxView(db: Database, grant: ProjectAccess, include = false) {
  const scope = recipient(db, grant)
  const unread = db
    .select({ value: count() })
    .from(notification)
    .where(and(scope, isNull(notification.readAt)))
    .get()!.value
  const entries = include
    ? db
        .select({
          event: notification,
          actor: user.name,
          project: project.name,
          projectId: issue.projectId,
          title: issue.title,
          key: issue.key,
          completedAt: issue.completedAt,
          dueAt: issue.dueAt,
          dueDate: issue.dueDate,
        })
        .from(notification)
        .innerJoin(
          issue,
          and(eq(issue.id, notification.issueId), eq(issue.workspaceId, notification.workspaceId)),
        )
        .leftJoin(
          project,
          and(eq(project.id, issue.projectId), eq(project.workspaceId, notification.workspaceId)),
        )
        .leftJoin(user, eq(user.id, notification.actorId))
        .where(scope)
        .orderBy(desc(notification.createdAt), notification.id)
        .all()
    : []
  return { entries, unread }
}
export async function inboxAction(ctx: Context, workspaceId: string, command: InboxCommand) {
  const grant = await access(ctx, workspaceId)
  const db = ctx.db
  const scope = recipient(db, grant)
  const updated = db
    .update(notification)
    .set({ readAt: new Date() })
    .where(
      and(
        scope,
        command.action === 'read' ? eq(notification.id, command.id) : isNull(notification.readAt),
      ),
    )
    .returning({ id: notification.workspaceId })
    .all()
  if (command.action === 'read' && !updated.length)
    throw new WorkspaceError('Notification not found.')
  for (const id of new Set(updated.map((r) => r.id))) publishChange(db, id)
}
