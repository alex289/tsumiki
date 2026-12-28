import { anchor, type Anchor } from '../../lib/recurrence'
import { references } from './external'
import { personalRules, syncReminders } from './reminders'
import type { ProjectAccess } from './projects'
import { randomUUID } from 'node:crypto'
import { and, eq, gte, or, isNull, desc, inArray, lt, ne } from 'drizzle-orm'
import { generateKeyBetween } from 'fractional-indexing'
import { z } from 'zod'
import { sizes, type Command } from '../../lib/project'
import type { SnoozeValue } from '../../lib/snooze'
import type { Database } from '../auth/registration'
import {
  externalReference,
  project,
  status,
  member,
  issue,
  label,
  issueLabel,
  user,
} from '../db/schema'
import { WorkspaceError } from './workspaces'

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0]
type IssueCommand = Extract<Command, { action: 'issue' | 'update' | 'label' | 'moveTodo' }>

function visibleLabels(db: Database | Tx, workspaceId: string, projectId: string | null) {
  return db
    .select()
    .from(label)
    .where(
      and(
        eq(label.workspaceId, workspaceId),
        or(isNull(label.projectId), projectId ? eq(label.projectId, projectId) : undefined),
      ),
    )
    .orderBy(label.name)
    .all()
}

export function issueView(db: Database, grant: ProjectAccess, projectId?: string) {
  const { workspaceId } = grant
  const issues = projectId
    ? db
        .select()
        .from(issue)
        .where(and(eq(issue.workspaceId, workspaceId), eq(issue.projectId, projectId)))
        .orderBy(issue.rank)
        .all()
    : []
  const links = projectId
    ? db
        .select({ issueId: issueLabel.issueId, labelId: issueLabel.labelId })
        .from(issueLabel)
        .innerJoin(issue, eq(issueLabel.issueId, issue.id))
        .where(
          and(
            eq(issueLabel.workspaceId, workspaceId),
            eq(issue.workspaceId, workspaceId),
            eq(issue.projectId, projectId),
          ),
        )
        .all()
    : []
  const byIssue = new Map<string, string[]>()
  for (const row of links) {
    const labels = byIssue.get(row.issueId) ?? []
    labels.push(row.labelId)
    byIssue.set(row.issueId, labels)
  }
  const refs = projectId ? references(db, grant, projectId) : undefined
  const rules = personalRules(db, grant, issues)
  return {
    issues: issues.map((i) => ({
      ...i,
      external: refs?.get(i.id) ?? null,
      reminders: rules.get(i.id) ?? [],
      labelIds: byIssue.get(i.id) ?? [],
    })),
    labels: visibleLabels(db, workspaceId, projectId ?? null),
  }
}

export function issueAction(tx: Tx, grant: ProjectAccess, command: IssueCommand, syncId?: string) {
  const { workspaceId, actor } = grant
  const { projectId } = command
  const current = projectId
    ? tx
        .select()
        .from(project)
        .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
        .get()
    : undefined
  if (projectId && !current) throw new WorkspaceError('Project not found.')
  if (command.action === 'label') {
    const { name, color } = command
    if (
      visibleLabels(tx, workspaceId, projectId).some(
        (l) => l.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw new WorkspaceError('That label already exists.')
    const id = randomUUID()
    tx.insert(label).values({ id, workspaceId, projectId, name, color }).run()
    return id
  }
  if (!current || !projectId) throw new WorkspaceError('Project not found.')
  const scope = and(eq(issue.workspaceId, workspaceId), eq(issue.projectId, projectId))
  if (command.action === 'moveTodo') {
    const source = and(
      eq(issue.workspaceId, workspaceId),
      isNull(issue.projectId),
      eq(issue.id, command.issueId),
    )
    const todo = tx.select().from(issue).where(source).get()
    if (!todo) throw new WorkspaceError('Todo not found.')
    validateEffort(current, todo.effort)
    const first = todoStatus(tx, workspaceId, projectId)
    const last = tx
      .select({ rank: issue.rank })
      .from(issue)
      .where(and(scope, eq(issue.statusId, first.id)))
      .orderBy(desc(issue.rank))
      .get()
    tx.update(issue)
      .set({
        projectId,
        key: allocateKey(tx, current),
        statusId: first.id,
        completedAt: null,
        recurrence: null,
        repeatAnchor: null,
        nextTodoId: null,
        rank: generateKeyBetween(last?.rank ?? null, null),
        updatedAt: new Date(),
      })
      .where(source)
      .run()
    return todo.id
  }
  const previous =
    command.action === 'update'
      ? tx
          .select()
          .from(issue)
          .where(and(scope, eq(issue.id, command.issueId)))
          .get()
      : undefined
  if (command.action === 'update' && !previous) throw new WorkspaceError('Issue not found.')
  const { labelIds, reminders, snooze, ...values } = command.fields
  if (previous) {
    const ref = tx
      .select()
      .from(externalReference)
      .where(
        and(
          eq(externalReference.workspaceId, workspaceId),
          eq(externalReference.issueId, previous.id),
        ),
      )
      .get()
    if (
      ref &&
      ref.connectorId !== syncId &&
      ('title' in values ||
        'body' in values ||
        'statusId' in values ||
        (ref.assignees.length > 0 && 'assigneeId' in values) ||
        (ref.sourceDueAt && ('dueAt' in values || 'dueDate' in values)))
    )
      throw new WorkspaceError('Fields managed by the source are read-only.')
  }
  normalizeDue(values)
  if (command.action === 'issue') values.statusId ??= todoStatus(tx, workspaceId, projectId).id
  const { effort, statusId, assigneeId } = values
  const targetStatus = statusId
    ? tx
        .select()
        .from(status)
        .where(
          and(
            eq(status.workspaceId, workspaceId),
            eq(status.projectId, projectId),
            eq(status.id, statusId),
          ),
        )
        .get()
    : previous?.statusId
      ? tx
          .select()
          .from(status)
          .where(
            and(
              eq(status.workspaceId, workspaceId),
              eq(status.projectId, projectId),
              eq(status.id, previous.statusId),
            ),
          )
          .get()
      : undefined
  if (statusId && !targetStatus) throw new WorkspaceError('Status not found.')
  validateAssignment(tx, workspaceId, projectId, assigneeId, labelIds)
  validateEffort(current, effort)
  const id = previous?.id ?? randomUUID()
  const now = new Date()
  const closed = targetStatus?.category === 'Done' || targetStatus?.category === 'Cancelled'
  const snoozeColumns = resolveSnooze(snooze, closed, actor, now, 'issue')
  let rank = previous?.rank
  // Read neighbors in the same transaction, excluding the moving card itself.
  const beforeId = command.action === 'update' ? command.beforeId : undefined
  const wanted = command.action === 'update' ? command.rank : undefined
  if ((beforeId !== undefined || wanted) && !statusId)
    throw new WorkspaceError('Choose a target status.')
  if (wanted && !validRank(wanted)) throw new WorkspaceError('Check the position of the issue.')
  if (statusId && (statusId !== previous?.statusId || beforeId !== undefined || wanted)) {
    const destination = and(scope, eq(issue.statusId, statusId), ne(issue.id, id))
    const right = beforeId
      ? tx
          .select({ rank: issue.rank })
          .from(issue)
          .where(and(destination, eq(issue.id, beforeId)))
          .get()
      : wanted
        ? tx
            .select({ rank: issue.rank })
            .from(issue)
            .where(and(destination, gte(issue.rank, wanted)))
            .orderBy(issue.rank)
            .get()
        : undefined
    if (beforeId && !right)
      throw new WorkspaceError('The destination changed. Try moving the issue again.')
    const left = tx
      .select({ rank: issue.rank })
      .from(issue)
      .where(and(destination, right ? lt(issue.rank, right.rank) : undefined))
      .orderBy(desc(issue.rank))
      .get()
    // Another issue can have taken the earlier position. Then this one goes above it.
    rank =
      wanted && right?.rank !== wanted
        ? wanted
        : generateKeyBetween(left?.rank ?? null, right?.rank ?? null)
  }
  if (command.action === 'issue') {
    const { title, body, priority, effort, assigneeId } = command.fields
    tx.insert(issue)
      .values({
        id,
        workspaceId,
        projectId,
        key: allocateKey(tx, current),
        dueAt: values.dueAt,
        dueDate: values.dueDate,
        ...snoozeColumns,
        title,
        body,
        statusId,
        priority,
        effort,
        assigneeId,
        rank: rank!,
        createdAt: now,
        updatedAt: now,
        createdBy: actor,
      })
      .run()
  } else {
    tx.update(issue)
      .set({ ...values, ...snoozeColumns, rank, updatedAt: now })
      .where(and(scope, eq(issue.id, id)))
      .run()
  }
  syncReminders(
    tx,
    grant,
    id,
    reminders,
    values.dueAt !== undefined || values.dueDate !== undefined,
    // A synced deadline is not a choice of the member who set up the connector.
    !syncId,
  )
  replaceLabels(tx, workspaceId, id, labelIds)
  return id
}

function validRank(rank: string) {
  try {
    return !!generateKeyBetween(rank, null)
  } catch {
    return false
  }
}

function todoStatus(tx: Tx, workspaceId: string, projectId: string) {
  const first = tx
    .select()
    .from(status)
    .where(
      and(
        eq(status.workspaceId, workspaceId),
        eq(status.projectId, projectId),
        eq(status.category, 'Todo'),
      ),
    )
    .orderBy(status.position)
    .get()
  if (!first) throw new WorkspaceError('This project needs a Todo status.')
  return first
}

function validateAssignment(
  tx: Tx,
  workspaceId: string,
  projectId: string | null,
  assigneeId?: string | null,
  labelIds?: string[],
) {
  if (
    assigneeId &&
    !tx
      .select()
      .from(member)
      .where(and(eq(member.organizationId, workspaceId), eq(member.userId, assigneeId)))
      .get()
  )
    throw new WorkspaceError('Choose a workspace member.')
  if (labelIds?.length) {
    const allowed = tx
      .select()
      .from(label)
      .where(
        and(
          eq(label.workspaceId, workspaceId),
          or(isNull(label.projectId), projectId ? eq(label.projectId, projectId) : undefined),
          inArray(label.id, labelIds),
        ),
      )
      .all()
    if (allowed.length !== labelIds.length) throw new WorkspaceError('Choose available labels.')
  }
}

function replaceLabels(tx: Tx, workspaceId: string, id: string, labelIds?: string[]) {
  if (labelIds) {
    tx.delete(issueLabel)
      .where(and(eq(issueLabel.workspaceId, workspaceId), eq(issueLabel.issueId, id)))
      .run()
    if (labelIds.length)
      tx.insert(issueLabel)
        .values(labelIds.map((labelId) => ({ workspaceId, issueId: id, labelId })))
        .run()
  }
}

type TodoCommand = Extract<Command, { action: 'todo' | 'editTodo' }>
export function todoAction(tx: Tx, grant: ProjectAccess, command: TodoCommand, original?: Anchor) {
  const { workspaceId, actor } = grant
  const { done, labelIds, reminders, snooze, ...changes } = command.fields
  const values: { repeatAnchor?: Anchor | null } & typeof changes = { ...changes }
  normalizeDue(values)
  validateAssignment(tx, workspaceId, null, values.assigneeId, labelIds)
  const now = new Date()
  const completedAt = done === undefined ? undefined : done ? now : null
  const id = command.action === 'todo' ? randomUUID() : command.issueId
  const current =
    command.action === 'editTodo'
      ? tx
          .select()
          .from(issue)
          .where(and(eq(issue.workspaceId, workspaceId), isNull(issue.projectId), eq(issue.id, id)))
          .get()
      : undefined
  if (command.action === 'editTodo' && !current) throw new WorkspaceError('Todo not found.')
  const closed = done !== undefined ? done : !!current?.completedAt
  const snoozeColumns = resolveSnooze(snooze, closed, actor, now, 'todo')
  const repeat = values.recurrence === undefined ? current?.recurrence : values.recurrence
  if (repeat) {
    const dueAt = values.dueAt === undefined ? (current?.dueAt ?? null) : values.dueAt
    const dueDate = values.dueDate === undefined ? (current?.dueDate ?? null) : values.dueDate
    if (!dueAt && !dueDate) throw new WorkspaceError('Set a due date for a repeating todo.')
    if (original) values.repeatAnchor = original
    else if (
      !current?.repeatAnchor ||
      current.dueAt?.getTime() !== dueAt?.getTime() ||
      current.dueDate !== dueDate ||
      repeat !== current.recurrence
    ) {
      const owner = tx.select({ zone: user.timeZone }).from(user).where(eq(user.id, actor)).get()!
      values.repeatAnchor = anchor({ dueAt, dueDate }, owner.zone)
    }
  } else if (values.recurrence === null) values.repeatAnchor = null
  if (command.action === 'todo') {
    tx.insert(issue)
      .values({
        ...values,
        ...snoozeColumns,
        id,
        workspaceId,
        title: command.fields.title,
        body: '',
        priority: values.priority ?? 'None',
        rank: generateKeyBetween(null, null),
        completedAt,
        createdBy: actor,
        createdAt: now,
        updatedAt: now,
      })
      .run()
  } else {
    const result = tx
      .update(issue)
      .set({ ...values, ...snoozeColumns, completedAt, updatedAt: now })
      .where(and(eq(issue.workspaceId, workspaceId), isNull(issue.projectId), eq(issue.id, id)))
      .run()
    if (!result.changes) throw new WorkspaceError('Todo not found.')
  }
  syncReminders(
    tx,
    grant,
    id,
    reminders,
    values.dueAt !== undefined || values.dueDate !== undefined,
  )
  replaceLabels(tx, workspaceId, id, labelIds)
  return id
}

export function todoView(db: Database, grant: ProjectAccess) {
  const { workspaceId } = grant
  const scope = and(eq(issue.workspaceId, workspaceId), isNull(issue.projectId))
  const todos = db
    .select({ item: issue, assignee: user.name })
    .from(issue)
    .leftJoin(
      member,
      and(eq(member.organizationId, workspaceId), eq(member.userId, issue.assigneeId)),
    )
    .leftJoin(user, eq(user.id, member.userId))
    .where(scope)
    .orderBy(issue.createdAt)
    .all()
  const links = db
    .select({ issueId: issueLabel.issueId, label })
    .from(issueLabel)
    .innerJoin(issue, eq(issue.id, issueLabel.issueId))
    .innerJoin(
      label,
      and(
        eq(label.id, issueLabel.labelId),
        eq(label.workspaceId, workspaceId),
        isNull(label.projectId),
      ),
    )
    .where(and(scope, eq(issueLabel.workspaceId, workspaceId)))
    .all()
  const labels = new Map<string, (typeof label.$inferSelect)[]>()
  for (const link of links) {
    const group = labels.get(link.issueId) ?? []
    group.push(link.label)
    labels.set(link.issueId, group)
  }
  const rules = personalRules(
    db,
    grant,
    todos.map((t) => t.item),
  )
  return todos.map(({ item: t, assignee }) => ({
    ...t,
    reminders: rules.get(t.id) ?? [],
    assignee,
    labels: labels.get(t.id) ?? [],
  }))
}
function validateEffort(current: typeof project.$inferSelect, effort?: string | null) {
  if (effort != null) {
    const schema =
      current.effortMode === 'sizes' ? z.enum(sizes) : z.string().regex(/^\d+(\.\d+)?$/)
    if (!schema.safeParse(effort).success)
      throw new WorkspaceError('Check the effort for this project.')
  }
}
function allocateKey(tx: Tx, current: typeof project.$inferSelect) {
  const { workspaceId, id: projectId } = current
  tx.update(project)
    .set({ nextNumber: current.nextNumber + 1 })
    .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
    .run()
  return current.key + '-' + current.nextNumber
}

function normalizeDue(values: { dueDate?: string | null; dueAt?: Date | null }) {
  if (values.dueAt && values.dueDate) throw new WorkspaceError('Choose one deadline.')
  if (values.dueAt) values.dueDate = null
  if (values.dueDate) values.dueAt = null
}

function resolveSnooze(
  snooze: SnoozeValue | undefined,
  closed: boolean,
  actor: string,
  now: Date,
  kind: 'issue' | 'todo',
) {
  if (snooze === undefined)
    return closed ? { snoozedAt: null, snoozedUntil: null, snoozedBy: null } : {}
  if (snooze === null) return { snoozedAt: null, snoozedUntil: null, snoozedBy: null }
  if (closed)
    throw new WorkspaceError(
      kind === 'issue' ? 'Closed issues cannot be snoozed.' : 'Completed todos cannot be snoozed.',
    )
  if (snooze === 'indefinite') return { snoozedAt: now, snoozedUntil: null, snoozedBy: actor }
  if (Number.isNaN(snooze.getTime()) || snooze <= now)
    throw new WorkspaceError('Choose a future time to snooze until.')
  return { snoozedAt: now, snoozedUntil: snooze, snoozedBy: actor }
}
