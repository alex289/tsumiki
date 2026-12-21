import { randomUUID } from 'node:crypto'
import { eq, and, isNull } from 'drizzle-orm'
import { nextDue } from '../../lib/recurrence'
import { fireTime } from '../../lib/reminders'
import { issue, issueLabel, reminder, user, member } from '../db/schema'
import { recordChange, type Origin } from './activity'
import { todoAction, type Tx } from './issues'
import type { ProjectAccess } from './workspaces'

// Called in the same transaction as completion, including MCP completions.
export function repeatTodo(tx: Tx, grant: ProjectAccess, id: string, origin: Origin) {
  const { workspaceId } = grant
  const scope = and(eq(issue.workspaceId, workspaceId), isNull(issue.projectId))
  const item = tx
    .select()
    .from(issue)
    .where(and(scope, eq(issue.id, id)))
    .get()
  if (!item?.completedAt || !item.recurrence || !item.repeatAnchor || item.nextTodoId) return
  const due = nextDue(item, item.recurrence, item.repeatAnchor, item.completedAt)
  const labelIds = tx
    .select({ id: issueLabel.labelId })
    .from(issueLabel)
    .where(and(eq(issueLabel.workspaceId, workspaceId), eq(issueLabel.issueId, id)))
    .all()
    .map((row) => row.id)
  const { title, priority, effort, recurrence } = item
  const assigneeId =
    (item.assigneeId &&
      tx
        .select({ id: member.userId })
        .from(member)
        .where(and(eq(member.organizationId, workspaceId), eq(member.userId, item.assigneeId)))
        .get()?.id) ||
    null
  const command = {
    action: 'todo' as const,
    fields: { title, assigneeId, priority, effort, recurrence, labelIds, ...due, reminders: [] },
  }
  const next = recordChange(tx, grant, command, origin, () =>
    todoAction(tx, grant, command, item.repeatAnchor!),
  )
  tx.update(issue)
    .set({ nextTodoId: next })
    .where(and(scope, eq(issue.id, id)))
    .run()
  // Copy each member's relative rules, including those already delivered for this occurrence.
  const rules = tx
    .select({ userId: user.id, zone: user.timeZone, rule: reminder.rule })
    .from(reminder)
    .innerJoin(
      member,
      and(eq(member.organizationId, workspaceId), eq(member.userId, reminder.userId)),
    )
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(reminder.workspaceId, workspaceId), eq(reminder.issueId, id)))
    .all()
  const seen = new Set<string>()
  for (const { userId, zone, rule } of rules) {
    if (rule.kind === 'absolute') continue
    const key = JSON.stringify([userId, rule])
    if (seen.has(key)) continue
    seen.add(key)
    const fireAt = fireTime(due, rule, zone)
    if (fireAt)
      tx.insert(reminder)
        .values({ id: randomUUID(), workspaceId, issueId: next, userId, rule, fireAt })
        .run()
  }
}
