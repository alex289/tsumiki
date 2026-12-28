import { notifyWatchers } from './watchers'
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import {
  externalReference,
  activity,
  issue,
  issueLabel,
  project,
  relation,
  status,
  type ChangeSet,
} from '../db/schema'
import type { Command } from '../../lib/project'
import { snoozeValue } from '../../lib/snooze'
import type { Tx } from './issues'
import type { ProjectAccess } from './projects'

export type Origin =
  | { source: 'ui' }
  | { source: 'mcp' | 'api_key' | 'connector'; clientName: string }

function snapshot(tx: Tx, workspaceId: string, command: Command, id?: string): ChangeSet {
  switch (command.action) {
    case 'moveTodo':
    case 'todo':
    case 'editTodo':
    case 'update':
    case 'issue': {
      const issueId = command.action === 'issue' || command.action === 'todo' ? id : command.issueId
      if (!issueId) return {}
      const row = tx
        .select()
        .from(issue)
        .where(and(eq(issue.workspaceId, workspaceId), eq(issue.id, issueId)))
        .get()
      if (!row) return {}
      const { title, body, statusId, priority, effort, assigneeId, rank } = row
      const labelIds = tx
        .select()
        .from(issueLabel)
        .where(and(eq(issueLabel.workspaceId, workspaceId), eq(issueLabel.issueId, issueId)))
        .all()
        .map((l) => l.labelId)
        .sort()
      const source = tx
        .select({
          state: externalReference.state,
          labels: externalReference.labels,
          assignees: externalReference.assignees,
          sourceDueAt: externalReference.sourceDueAt,
        })
        .from(externalReference)
        .where(
          and(
            eq(externalReference.workspaceId, workspaceId),
            eq(externalReference.issueId, issueId),
          ),
        )
        .get()
      const currentSnooze = snoozeValue(row)
      return {
        ...(source
          ? {
              sourceState: source.state,
              sourceAssignees: source.assignees,
              sourceDeadline: source.sourceDueAt?.toISOString() ?? null,
              sourceLabels: source.labels.map((l) => l.name + ':' + l.color),
            }
          : {}),
        key: row.key,
        projectId: row.projectId,
        title,
        body,
        statusId,
        priority,
        effort,
        assigneeId,
        rank,
        labelIds,
        dueDate: row.dueDate,
        dueAt: row.dueAt?.toISOString() ?? null,
        snooze: currentSnooze instanceof Date ? currentSnooze.toISOString() : currentSnooze,
        recurrence: row.recurrence,
        completedAt: row.completedAt?.toISOString() ?? null,
      }
    }
    case 'deleteIssue': {
      const value = tx
        .select({ key: issue.key, title: issue.title, projectId: issue.projectId })
        .from(issue)
        .where(and(eq(issue.workspaceId, workspaceId), eq(issue.id, command.issueId)))
        .get()
      return value ?? {}
    }
    case 'status': {
      const statusId = command.statusId ?? id
      if (!statusId) return {}
      const value = tx
        .select()
        .from(status)
        .where(and(eq(status.workspaceId, workspaceId), eq(status.id, statusId)))
        .get()
      return value ? { name: value.name, color: value.color, category: value.category } : {}
    }
    case 'renameProject': {
      const value = tx
        .select({ name: project.name })
        .from(project)
        .where(and(eq(project.workspaceId, workspaceId), eq(project.id, command.projectId)))
        .get()
      return value ?? {}
    }
    case 'link':
    case 'unlink': {
      const relationId = command.action === 'link' ? id : command.relationId
      if (!relationId) return {}
      const link = tx
        .select()
        .from(relation)
        .where(and(eq(relation.workspaceId, workspaceId), eq(relation.id, relationId)))
        .get()
      return link ? { sourceId: link.sourceId, targetId: link.targetId, type: link.type } : {}
    }
    case 'label':
      return id ? { name: command.name, color: command.color } : {}
    case 'project':
      return id ? { name: command.name, key: command.key, effortMode: command.effortMode } : {}
    case 'comment':
      return id ? { body: command.body } : {}
  }
}

export function recordChange(
  tx: Tx,
  { workspaceId, actor }: ProjectAccess,
  command: Command,
  origin: Origin,
  apply: () => string,
) {
  const before = snapshot(tx, workspaceId, command)
  const entityId = apply()
  const after = snapshot(tx, workspaceId, command, entityId)
  for (const key of Object.keys(before)) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) {
      delete before[key]
      delete after[key]
    }
  }
  if ('fields' in command && command.fields.reminders && !Object.keys(after).length) {
    if (origin.source === 'ui') return entityId
    after.reminders = 'updated'
  }
  const issueId =
    command.action === 'issue' || command.action === 'todo'
      ? entityId
      : // The entry has to outlive a deleted issue.
        'issueId' in command && command.action !== 'deleteIssue'
        ? command.issueId
        : null
  const data = {
    workspaceId,
    issueId,
    actorId: actor,
    action: command.action,
    entityId,
    before,
    after,
    createdAt: new Date(),
    ...origin,
  }
  if (issueId && command.action !== 'link' && command.action !== 'unlink')
    notifyWatchers(tx, issueId, data)
  tx.insert(activity)
    .values({ ...data, id: randomUUID() })
    .run()
  if (command.action === 'link' || command.action === 'unlink') {
    const link = command.action === 'link' ? after : before
    const other = link.sourceId === issueId ? link.targetId : link.sourceId
    if (typeof other === 'string')
      tx.insert(activity)
        .values({ ...data, id: randomUUID(), issueId: other })
        .run()
  }
  return entityId
}
