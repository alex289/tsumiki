import { randomUUID } from 'node:crypto'
import { and, eq, isNull, lte, or, isNotNull } from 'drizzle-orm'
import { local } from '../../lib/dates'
import type { Database } from '../auth/registration'
import { issue, member, organization, notification, reminder, status, user } from '../db/schema'
import { publishChange } from '../domain/events'
import type { Tx } from '../domain/issues'

// Jobs have no interactive session. Recheck each recipient's membership at delivery.
function deliver(tx: Tx, workspaceId: string, owner: string | null, now: Date) {
  const activeMember = and(
    eq(member.organizationId, workspaceId),
    owner ? eq(member.userId, owner) : undefined,
  )
  const state = and(eq(status.workspaceId, workspaceId), eq(status.id, issue.statusId))
  const due = tx
    .select({ row: reminder, completed: issue.completedAt, category: status.category })
    .from(reminder)
    .innerJoin(issue, and(eq(issue.workspaceId, workspaceId), eq(issue.id, reminder.issueId)))
    .innerJoin(member, and(activeMember, eq(member.userId, reminder.userId)))
    .leftJoin(status, state)
    .where(
      and(
        eq(reminder.workspaceId, workspaceId),
        isNull(reminder.sentAt),
        lte(reminder.fireAt, now),
      ),
    )
    .all()
  let changed = false
  for (const { row, completed, category } of due) {
    tx.update(reminder)
      .set({ sentAt: now })
      .where(and(eq(reminder.workspaceId, workspaceId), eq(reminder.id, row.id)))
      .run()
    if (completed || category === 'Done' || category === 'Cancelled') continue
    tx.insert(notification)
      .values({
        id: randomUUID(),
        workspaceId,
        userId: row.userId,
        issueId: row.issueId,
        kind: 'reminder',
        deliveryKey: row.id,
        createdAt: now,
      })
      .run()
    changed = true
  }
  const deadlines = tx
    .select({ item: issue, recipient: user.id, zone: user.timeZone, category: status.category })
    .from(issue)
    .innerJoin(member, and(activeMember, eq(member.userId, issue.assigneeId)))
    .innerJoin(user, eq(user.id, member.userId))
    .leftJoin(status, state)
    .where(
      and(
        eq(issue.workspaceId, workspaceId),
        isNull(issue.completedAt),
        or(lte(issue.dueAt, now), isNotNull(issue.dueDate)),
      ),
    )
    .all()
  for (const { item, recipient, zone, category } of deadlines) {
    if (category === 'Done' || category === 'Cancelled') continue
    if (item.dueDate && item.dueDate >= local(now, zone).toPlainDate().toString()) continue
    const result = tx
      .insert(notification)
      .values({
        id: randomUUID(),
        workspaceId,
        userId: recipient,
        issueId: item.id,
        kind: 'overdue',
        deliveryKey: 'overdue:' + (item.dueDate ?? item.dueAt?.toISOString()),
        createdAt: now,
      })
      .onConflictDoNothing()
      .run()
    if (result.changes) changed = true
  }
  return changed
}

export function deliverDue(db: Database, now = new Date()) {
  for (const { id, owner } of db
    .select({ id: organization.id, owner: organization.personalOwnerId })
    .from(organization)
    .all()) {
    if (db.transaction((tx) => deliver(tx, id, owner, now))) publishChange(db, id)
  }
}

export function startScheduler(db: Database) {
  let timer: ReturnType<typeof setTimeout>
  function tick() {
    try {
      deliverDue(db)
    } catch {
      console.error('Reminder delivery failed. Retrying next minute.')
    }
    timer = setTimeout(tick, 60000 - (Date.now() % 60000))
    timer.unref()
  }
  tick()
  return () => clearTimeout(timer)
}
