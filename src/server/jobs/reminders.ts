import { notify } from '../domain/notify'
import { and, eq, inArray, isNull, lte, or, isNotNull } from 'drizzle-orm'
import { local } from '../../lib/dates'
import { isSnoozed } from '../../lib/snooze'
import type { Database } from '../auth/registration'
import { issue, member, organization, reminder, status, user } from '../db/schema'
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
    .select({
      row: reminder,
      completed: issue.completedAt,
      snoozedAt: issue.snoozedAt,
      snoozedUntil: issue.snoozedUntil,
      category: status.category,
    })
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
  for (const { row, completed, snoozedAt, snoozedUntil, category } of due) {
    tx.update(reminder)
      .set({ sentAt: now })
      .where(and(eq(reminder.workspaceId, workspaceId), eq(reminder.id, row.id)))
      .run()
    const suppressedBySnooze = !!snoozedAt && (snoozedUntil === null || row.fireAt <= snoozedUntil)
    if (completed || category === 'Done' || category === 'Cancelled' || suppressedBySnooze) continue
    notify(tx, {
      workspaceId,
      userId: row.userId,
      issueId: row.issueId,
      kind: 'reminder',
      deliveryKey: row.id,
      createdAt: now,
    })
    changed = true
  }
  const waking = tx
    .select({ item: issue, category: status.category })
    .from(issue)
    .leftJoin(status, state)
    .where(
      and(
        eq(issue.workspaceId, workspaceId),
        isNotNull(issue.snoozedAt),
        isNotNull(issue.snoozedUntil),
        lte(issue.snoozedUntil, now),
      ),
    )
    .all()
  for (const { item, category } of waking) {
    const until = item.snoozedUntil!
    tx.update(issue)
      .set({ snoozedAt: null, snoozedUntil: null, snoozedBy: null })
      .where(and(eq(issue.workspaceId, workspaceId), eq(issue.id, item.id)))
      .run()
    changed = true
    if (item.completedAt || category === 'Done' || category === 'Cancelled') continue
    const candidates = new Set(
      [item.assigneeId, item.snoozedBy].filter((v): v is string => Boolean(v)),
    )
    if (!candidates.size && owner && !item.projectId) candidates.add(owner)
    if (!candidates.size) continue
    const recipients = tx
      .select({ userId: member.userId })
      .from(member)
      .where(and(activeMember, inArray(member.userId, [...candidates])))
      .all()
    for (const { userId } of recipients) {
      notify(tx, {
        workspaceId,
        userId,
        issueId: item.id,
        kind: 'snooze',
        deliveryKey: 'snooze:' + until.toISOString(),
        createdAt: now,
      })
    }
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
    if (category === 'Done' || category === 'Cancelled' || isSnoozed(item, now)) continue
    if (item.dueDate && item.dueDate >= local(now, zone).toPlainDate().toString()) continue
    const result = notify(tx, {
      workspaceId,
      userId: recipient,
      issueId: item.id,
      kind: 'overdue',
      deliveryKey: 'overdue:' + (item.dueDate ?? item.dueAt?.toISOString()),
      createdAt: now,
    })
    if (result) changed = true
  }
  return changed
}

export function deliverDue(db: Database, now = new Date()) {
  for (const { id, owner } of db
    .select({ id: organization.id, owner: organization.personalOwnerId })
    .from(organization)
    .all()) {
    // One workspace that cannot be processed must not hold back the reminders of all others.
    try {
      if (db.transaction((tx) => deliver(tx, id, owner, now))) publishChange(db, id)
    } catch {
      console.error('Reminder delivery failed for a workspace. Retrying next minute.')
    }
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
