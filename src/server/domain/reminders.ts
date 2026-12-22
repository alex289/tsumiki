import { randomUUID } from 'node:crypto'
import { and, eq, isNull, inArray, or, sql } from 'drizzle-orm'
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
        // A delivered relative rule still applies when the deadline moves or the todo repeats.
        or(isNull(reminder.sentAt), sql`json_extract(${reminder.rule}, '$.kind') <> 'absolute'`),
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
  const now = new Date()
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
        'issueId' in filter
          ? eq(reminder.issueId, filter.issueId)
          : and(eq(reminder.userId, filter.userId), isNull(reminder.sentAt)),
      ),
    )
    // Pending rows first, so they take precedence over delivered ones.
    .orderBy(reminder.sentAt)
    .all()
  const armed = new Set<string>()
  for (const { item, row, zone } of rows) {
    if (row.rule.kind === 'absolute') continue
    const key = JSON.stringify([row.userId, row.rule])
    const fireAt = fireTime(item, row.rule, zone)
    const scope = and(eq(reminder.workspaceId, workspaceId), eq(reminder.id, row.id))
    // Delivered copies of a rule would otherwise all be sent again.
    if (!fireAt || (row.sentAt && armed.has(key))) tx.delete(reminder).where(scope).run()
    else if (!row.sentAt) tx.update(reminder).set({ fireAt }).where(scope).run()
    // A later deadline needs the reminder again. A new ID lets it be delivered once more.
    else if (fireAt > now)
      tx.update(reminder).set({ id: randomUUID(), fireAt, sentAt: null }).where(scope).run()
    armed.add(key)
  }
}

export function syncReminders(
  tx: Tx,
  { workspaceId, actor }: ProjectAccess,
  issueId: string,
  rules: Rule[] | undefined,
  dueChanged: boolean,
  defaults = true,
) {
  if (!rules && !dueChanged) return
  const own = and(
    eq(reminder.workspaceId, workspaceId),
    eq(reminder.issueId, issueId),
    eq(reminder.userId, actor),
  )
  if (dueChanged) reschedule(tx, workspaceId, { issueId })
  if (!rules && !defaults) return
  // Delivered fixed times are history. The inbox still refers to them for snoozed entries.
  const current = tx
    .select()
    .from(reminder)
    .where(own)
    .all()
    .filter((r) => !r.sentAt || r.rule.kind !== 'absolute')
  // Defaults only apply while the member has no reminder of their own.
  if (!rules && current.length) return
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
  const key = (rule: Rule) => JSON.stringify(Object.entries(rule).sort())
  const wanted = new Map(rules.map((rule) => [key(rule), rule]))
  for (const row of current) {
    // Keep unchanged rules, or one that was already delivered would be sent again.
    if (wanted.delete(key(row.rule))) continue
    tx.delete(reminder)
      .where(and(own, eq(reminder.id, row.id)))
      .run()
  }
  for (const rule of wanted.values()) {
    const fireAt = fireTime(item, rule, owner.timeZone)
    if (!fireAt)
      throw new WorkspaceError('Choose a matching due date and time for relative reminders.')
    tx.insert(reminder)
      .values({ id: randomUUID(), workspaceId, issueId, userId: actor, rule, fireAt })
      .run()
  }
}
