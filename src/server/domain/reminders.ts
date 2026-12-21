import { randomUUID } from 'node:crypto'
import { and, eq, isNull, inArray } from 'drizzle-orm'
import { fireTime, type Rule } from '../../lib/reminders'
import { issue, reminder, user, member } from '../db/schema'
import type { Database } from '../auth/registration'
import type { ProjectAccess } from './projects'
import type { Tx } from './issues'
import { WorkspaceError } from './workspaces'

export function personalRules(
  db: Database,
  { workspaceId, actor }: ProjectAccess,
  items: { id: string }[],
) {
  const rules = new Map<string, Rule[]>()
  if (!items.length) return rules
  for (const row of db
    .select()
    .from(reminder)
    .where(
      and(
        eq(reminder.workspaceId, workspaceId),
        eq(reminder.userId, actor),
        inArray(
          reminder.issueId,
          items.map((t) => t.id),
        ),
        isNull(reminder.sentAt),
      ),
    )
    .orderBy(reminder.fireAt)
    .all()) {
    const current = rules.get(row.issueId) ?? []
    current.push(row.rule)
    rules.set(row.issueId, current)
  }
  return rules
}

// Recalculate calendar offsets in each owner's zone, even when another member changes the deadline.
export function reschedule(
  tx: Tx,
  workspaceId: string,
  filter: { issueId: string } | { userId: string },
) {
  const rows = tx
    .select({ item: issue, row: reminder, zone: user.timeZone })
    .from(reminder)
    .innerJoin(issue, and(eq(issue.id, reminder.issueId), eq(issue.workspaceId, workspaceId)))
    .innerJoin(
      member,
      and(eq(member.organizationId, workspaceId), eq(member.userId, reminder.userId)),
    )
    .innerJoin(user, eq(user.id, member.userId))
    .where(
      and(
        eq(reminder.workspaceId, workspaceId),
        isNull(reminder.sentAt),
        'issueId' in filter
          ? eq(reminder.issueId, filter.issueId)
          : eq(reminder.userId, filter.userId),
      ),
    )
    .all()
  for (const { item, row, zone } of rows) {
    if (row.rule.kind === 'absolute') continue
    const fireAt = fireTime(item, row.rule, zone)
    const scope = and(eq(reminder.workspaceId, workspaceId), eq(reminder.id, row.id))
    if (fireAt) tx.update(reminder).set({ fireAt }).where(scope).run()
    else tx.delete(reminder).where(scope).run()
  }
}

export function syncReminders(
  tx: Tx,
  { workspaceId, actor }: ProjectAccess,
  issueId: string,
  rules: Rule[] | undefined,
  dueChanged: boolean,
) {
  if (!rules && !dueChanged) return
  const scope = and(
    eq(reminder.workspaceId, workspaceId),
    eq(reminder.issueId, issueId),
    eq(reminder.userId, actor),
    isNull(reminder.sentAt),
  )
  if (dueChanged) reschedule(tx, workspaceId, { issueId })
  if (!rules && tx.select().from(reminder).where(scope).get()) return
  const item = tx
    .select()
    .from(issue)
    .where(and(eq(issue.workspaceId, workspaceId), eq(issue.id, issueId)))
    .get()
  const owner = tx.select().from(user).where(eq(user.id, actor)).get()
  if (!owner || !item) throw new WorkspaceError('Issue not found.')
  if (!rules) {
    if (item.dueAt && owner.timedMinutes !== null)
      rules = [{ kind: 'before', minutes: owner.timedMinutes }]
    else if (item.dueDate && owner.allDayTime)
      rules = [{ kind: 'calendar', days: 0, time: owner.allDayTime }]
    else return
  }
  tx.delete(reminder).where(scope).run()
  for (const rule of rules) {
    const fireAt = fireTime(item, rule, owner.timeZone)
    if (!fireAt)
      throw new WorkspaceError('Choose a matching due date and time for relative reminders.')
    tx.insert(reminder)
      .values({ id: randomUUID(), workspaceId, issueId, userId: actor, rule, fireAt })
      .run()
  }
}
