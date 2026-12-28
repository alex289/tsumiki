import { and, asc, eq, inArray, isNotNull, isNull, notInArray, or } from 'drizzle-orm'
import { issue, issueLabel, label, project, status, user } from '../db/schema'
import { todoGroup } from '../../lib/dates'
import { isSnoozed } from '../../lib/snooze'
import type { Database } from '../auth/registration'
import { references } from './external'
import { todoView } from './issues'
import { personalId } from './personal'
import { personalRules } from './reminders'
import { accessibleIds, type ProjectAccess } from './workspaces'

const closed = ['Done', 'Cancelled'] as const

// Todos in a personal workspace belong to its owner, assigned or not.
function mine(actor: string) {
  return or(
    eq(issue.assigneeId, actor),
    and(
      isNull(issue.assigneeId),
      isNull(issue.projectId),
      eq(issue.workspaceId, personalId(actor)),
    ),
  )
}

// Open issues assigned to the user and the todos of every workspace they belong to.
export function workView(db: Database, grant: ProjectAccess) {
  const { actor } = grant
  const ids = accessibleIds(db, actor)
  const rows = db
    .select({ item: issue, project: { name: project.name, key: project.key } })
    .from(issue)
    .innerJoin(
      project,
      and(eq(project.id, issue.projectId), eq(project.workspaceId, issue.workspaceId)),
    )
    .innerJoin(
      status,
      and(
        eq(status.id, issue.statusId),
        eq(status.workspaceId, issue.workspaceId),
        eq(status.projectId, project.id),
      ),
    )
    .where(
      and(
        inArray(issue.workspaceId, ids),
        eq(issue.assigneeId, actor),
        notInArray(status.category, [...closed]),
      ),
    )
    .orderBy(asc(issue.createdAt))
    .all()
  const issueIds = rows.map((row) => row.item.id)
  const projectIds = [...new Set(rows.map((row) => row.item.projectId!))]
  const links = db
    .select({ issueId: issueLabel.issueId, label })
    .from(issueLabel)
    .innerJoin(
      label,
      and(eq(label.id, issueLabel.labelId), eq(label.workspaceId, issueLabel.workspaceId)),
    )
    .where(and(inArray(issueLabel.workspaceId, ids), inArray(issueLabel.issueId, issueIds)))
    .orderBy(label.name)
    .all()
  const issues = ids.flatMap((workspaceId) => {
    const scope = { ...grant, workspaceId }
    const own = rows.filter((row) => row.item.workspaceId === workspaceId)
    const rules = personalRules(
      db,
      scope,
      own.map((row) => row.item),
    )
    const refs = new Map(
      [...new Set(own.map((row) => row.item.projectId!))].flatMap((id) => [
        ...references(db, scope, id),
      ]),
    )
    return own.map(({ item, project }) => ({
      ...item,
      project,
      mine: true,
      assignee: null,
      reminders: rules.get(item.id) ?? [],
      external: refs.get(item.id) ?? null,
      labels: links.filter((link) => link.issueId === item.id).map((link) => link.label),
    }))
  })
  const todos = ids.flatMap((workspaceId) =>
    todoView(db, { ...grant, workspaceId }).map((todo) => ({
      ...todo,
      project: null,
      external: null,
      mine:
        todo.assigneeId === actor || (!todo.assigneeId && todo.workspaceId === personalId(actor)),
    })),
  )
  return {
    items: [...issues, ...todos],
    // Everything these items can be labelled with.
    labels: db
      .select()
      .from(label)
      .where(
        and(
          inArray(label.workspaceId, ids),
          or(isNull(label.projectId), inArray(label.projectId, projectIds)),
        ),
      )
      .orderBy(label.name)
      .all(),
    statuses: db
      .select()
      .from(status)
      .where(and(inArray(status.workspaceId, ids), inArray(status.projectId, projectIds)))
      .orderBy(status.position)
      .all(),
  }
}

export function dueCount(db: Database, { actor }: ProjectAccess, now = new Date()) {
  const { zone } = db.select({ zone: user.timeZone }).from(user).where(eq(user.id, actor)).get()!
  return db
    .select({
      dueAt: issue.dueAt,
      dueDate: issue.dueDate,
      completedAt: issue.completedAt,
      snoozedAt: issue.snoozedAt,
      snoozedUntil: issue.snoozedUntil,
    })
    .from(issue)
    .leftJoin(status, and(eq(status.id, issue.statusId), eq(status.workspaceId, issue.workspaceId)))
    .where(
      and(
        inArray(issue.workspaceId, accessibleIds(db, actor)),
        mine(actor),
        isNull(issue.completedAt),
        or(isNull(status.id), notInArray(status.category, [...closed])),
        or(isNotNull(issue.dueAt), isNotNull(issue.dueDate)),
      ),
    )
    .all()
    .filter(
      (item) => !isSnoozed(item, now) && ['Overdue', 'Today'].includes(todoGroup(item, now, zone)),
    ).length
}
