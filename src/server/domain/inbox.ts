import { snoozeTime } from '../../lib/dates'
import { and, eq, inArray, desc, isNull, count, sql, getTableColumns } from 'drizzle-orm'
import { doc, issue, project, user, notification, reminder, status } from '../db/schema'
import type { Database } from '../auth/registration'
import { accessibleIds, WorkspaceError, type Context } from './workspaces'
import { access, type ProjectAccess } from './workspaces'
import type { InboxCommand } from '../../lib/project'
import { publishChange } from './events'

function recipient(db: Database, grant: ProjectAccess) {
  return and(
    eq(notification.inbox, true),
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
  // The emailed invitation link is the proof of possession. Never expose it by matching an account email.
  const {
    invitationId: _invitation,
    deliveryKey: _delivery,
    ...fields
  } = getTableColumns(notification)
  const projectId = sql<string | null>`coalesce(${issue.projectId},${doc.projectId})`
  const entries = include
    ? db
        .select({
          event: fields,
          actor: user.name,
          actorImage: user.image,
          project: project.name,
          projectId,
          title: sql<string>`coalesce(${issue.title},${doc.title},${notification.description},'Invitation')`,
          key: issue.key,
          completedAt: issue.completedAt,
          category: status.category,
          snoozedUntil: reminder.fireAt,
          dueAt: issue.dueAt,
          dueDate: issue.dueDate,
        })
        .from(notification)
        .leftJoin(
          issue,
          and(eq(issue.id, notification.issueId), eq(issue.workspaceId, notification.workspaceId)),
        )
        .leftJoin(
          doc,
          and(eq(doc.workspaceId, notification.workspaceId), eq(doc.id, notification.docId)),
        )
        .leftJoin(
          project,
          and(eq(project.id, projectId), eq(project.workspaceId, notification.workspaceId)),
        )
        .leftJoin(
          status,
          and(eq(status.workspaceId, notification.workspaceId), eq(status.id, issue.statusId)),
        )
        .leftJoin(
          reminder,
          and(
            eq(reminder.workspaceId, notification.workspaceId),
            eq(reminder.userId, grant.actor),
            eq(reminder.id, notification.id),
          ),
        )
        .leftJoin(user, eq(user.id, notification.actorId))
        .where(scope)
        .orderBy(desc(notification.createdAt), notification.id)
        .all()
    : []
  return { entries, unread, inboxLoaded: include }
}
export async function inboxAction(ctx: Context, workspaceId: string, command: InboxCommand) {
  const grant = await access(ctx, workspaceId)
  const db = ctx.db
  const scope = recipient(db, grant)
  if (command.action === 'snooze') {
    const id = db.transaction((tx) => {
      const row = tx
        .select({
          event: notification,
          zone: user.timeZone,
          completed: issue.completedAt,
          category: status.category,
        })
        .from(notification)
        .innerJoin(
          issue,
          and(eq(issue.workspaceId, notification.workspaceId), eq(issue.id, notification.issueId)),
        )
        .innerJoin(user, eq(user.id, notification.userId))
        .leftJoin(
          status,
          and(eq(status.workspaceId, notification.workspaceId), eq(status.id, issue.statusId)),
        )
        .where(
          and(
            scope,
            eq(notification.id, command.id),
            inArray(notification.kind, ['reminder', 'overdue']),
          ),
        )
        .get()
      if (!row || row.completed || row.category === 'Done' || row.category === 'Cancelled')
        throw new WorkspaceError('Reminder unavailable.')
      const { event, zone } = row
      const now = new Date()
      const fireAt = snoozeTime(command.choice, now, zone)
      if (!fireAt) throw new WorkspaceError('This evening has passed.')
      // The source notification ID makes a duplicate click idempotent.
      tx.insert(reminder)
        .values({
          id: event.id,
          userId: grant.actor,
          workspaceId: event.workspaceId,
          issueId: event.issueId!,
          rule: { kind: 'absolute', at: fireAt.toISOString() },
          fireAt,
        })
        .onConflictDoNothing()
        .run()
      tx.update(notification)
        .set({ readAt: now })
        .where(and(scope, eq(notification.id, event.id)))
        .run()
      return event.workspaceId
    })
    publishChange(db, id)
    return
  }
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
