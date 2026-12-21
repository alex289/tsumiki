import { randomUUID } from 'node:crypto'
import { and, eq, or, isNotNull } from 'drizzle-orm'
import { issue, relation, status, comment, activity } from '../db/schema'
import type { Command } from '../../lib/project'
import type { ProjectAccess } from './projects'
import type { Database } from '../auth/registration'
import type { Tx } from './issues'
import { WorkspaceError } from './workspaces'

export function issueDetails(db: Database, { workspaceId }: ProjectAccess, issueId: string) {
  const targets = db
    .select({
      id: issue.id,
      projectId: issue.projectId,
      title: issue.title,
      key: issue.key,
      status: status.name,
    })
    .from(issue)
    .innerJoin(status, and(eq(issue.statusId, status.id), eq(status.workspaceId, workspaceId)))
    .where(and(eq(issue.workspaceId, workspaceId), isNotNull(issue.projectId)))
    .orderBy(issue.key)
    .all()
    .filter((t) => t.id !== issueId)
  const links = db
    .select()
    .from(relation)
    .where(
      and(
        eq(relation.workspaceId, workspaceId),
        or(eq(relation.sourceId, issueId), eq(relation.targetId, issueId)),
      ),
    )
    .all()
  const relations = links.flatMap((link) => {
    const outgoing = link.sourceId === issueId
    const target = targets.find((t) => t.id === (outgoing ? link.targetId : link.sourceId))
    const label =
      link.type === 'relates'
        ? 'Relates to'
        : link.type === 'parent'
          ? outgoing
            ? 'Parent of'
            : 'Sub-issue of'
          : outgoing
            ? 'Blocks'
            : 'Blocked by'
    return target ? [{ id: link.id, label, target }] : []
  })
  const comments = db
    .select()
    .from(comment)
    .where(and(eq(comment.workspaceId, workspaceId), eq(comment.issueId, issueId)))
    .orderBy(comment.createdAt)
    .all()
  const history = db
    .select()
    .from(activity)
    .where(and(eq(activity.workspaceId, workspaceId), eq(activity.issueId, issueId)))
    .orderBy(activity.createdAt)
    .all()
  return { issueId, targets, relations, comments, history }
}

export function linkIssues(
  tx: Tx,
  { workspaceId }: ProjectAccess,
  command: Extract<Command, { action: 'link' | 'unlink' }>,
) {
  const { issueId, projectId } = command
  if (
    !tx
      .select()
      .from(issue)
      .where(
        and(
          eq(issue.workspaceId, workspaceId),
          eq(issue.projectId, projectId),
          eq(issue.id, issueId),
        ),
      )
      .get()
  )
    throw new WorkspaceError('Issue not found.')
  const scope = eq(relation.workspaceId, workspaceId)
  if (command.action === 'unlink') {
    const removed = tx
      .delete(relation)
      .where(
        and(
          scope,
          eq(relation.id, command.relationId),
          or(eq(relation.sourceId, issueId), eq(relation.targetId, issueId)),
        ),
      )
      .returning()
      .get()
    if (!removed) throw new WorkspaceError('Relation not found.')
    return removed.id
  }
  const { type, targetId: other } = command
  if (
    other === issueId ||
    !tx
      .select()
      .from(issue)
      .where(
        and(eq(issue.workspaceId, workspaceId), eq(issue.id, other), isNotNull(issue.projectId)),
      )
      .get()
  )
    throw new WorkspaceError('Choose another issue in this workspace.')
  const reverse = type === 'relates' ? issueId > other : command.reverse
  const [sourceId, targetId] = reverse ? [other, issueId] : [issueId, other]
  if (
    tx
      .select()
      .from(relation)
      .where(
        and(
          scope,
          eq(relation.type, type),
          eq(relation.sourceId, sourceId),
          eq(relation.targetId, targetId),
        ),
      )
      .get()
  )
    throw new WorkspaceError('These issues are already linked.')
  if (type === 'parent') {
    const parents = tx
      .select()
      .from(relation)
      .where(and(scope, eq(relation.type, 'parent')))
      .all()
    const byChild = new Map(parents.map((r) => [r.targetId, r.sourceId]))
    if (byChild.has(targetId)) throw new WorkspaceError('This issue already has a parent.')
    for (let ancestor: string | undefined = sourceId; ancestor; ancestor = byChild.get(ancestor)) {
      if (ancestor === targetId) throw new WorkspaceError('An issue cannot be its own ancestor.')
    }
  }
  const id = randomUUID()
  tx.insert(relation).values({ workspaceId, id, sourceId, targetId, type }).run()
  return id
}

export function addComment(
  tx: Tx,
  { workspaceId, actor }: ProjectAccess,
  command: Extract<Command, { action: 'comment' }>,
) {
  const { issueId, projectId, body } = command
  const now = new Date()
  const updated = tx
    .update(issue)
    .set({ updatedAt: now })
    .where(
      and(
        eq(issue.workspaceId, workspaceId),
        eq(issue.projectId, projectId),
        eq(issue.id, issueId),
      ),
    )
    .returning({ id: issue.id })
    .get()
  if (!updated) throw new WorkspaceError('Issue not found.')
  const id = randomUUID()
  tx.insert(comment)
    .values({ id, workspaceId, issueId, authorId: actor, body, createdAt: now })
    .run()
  return id
}
