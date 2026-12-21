import { repeatTodo } from './repeat'
import { projectViews } from './views'
import { wikiTargets, backlinks, indexLinks } from './wiki'
import { docView } from './docs'
import { inboxView } from './inbox'
import { publishChange } from './events'
import { recordChange, type Origin } from './activity'
import type { Tx } from './issues'
import { issueDetails, linkIssues, addComment } from './issue-details'
import { issueView, issueAction, todoAction, todoView } from './issues'
import { randomUUID } from 'node:crypto'
import { and, eq, inArray, desc } from 'drizzle-orm'
import { project, status, issue, externalReference, sketch } from '../db/schema'
import { defaultStatuses, type Command, type ProjectQuery } from '../../lib/project'
import {
  accessibleIds,
  type Context,
  access,
  type ProjectAccess,
  WorkspaceError,
} from './workspaces'

export type { ProjectAccess } from './workspaces'
export async function projectView(
  ctx: Context,
  { workspaceId, projectId, issueId, todos, inbox, docs, docId, assigned }: ProjectQuery,
) {
  const grant = await access(ctx, workspaceId)
  const { db } = ctx
  const projects = db
    .select()
    .from(project)
    .where(eq(project.workspaceId, workspaceId))
    .orderBy(project.createdAt)
    .all()
  const current = projectId ? projects.find((p) => p.id === projectId) : projects[0]
  const statuses = current
    ? db
        .select()
        .from(status)
        .where(and(eq(status.workspaceId, workspaceId), eq(status.projectId, current.id)))
        .orderBy(status.position)
        .all()
    : []
  const data = issueView(db, grant, current?.id)
  const detail =
    issueId && data.issues.some((i) => i.id === issueId) ? issueDetails(db, grant, issueId) : null
  const library = docs && current ? docView(db, grant, current.id, docId) : null
  const issueKey = detail ? data.issues.find((i) => i.id === issueId)?.key : null
  const links = library?.selected
    ? backlinks(db, grant, library.selected.title, current!.id)
    : issueKey
      ? backlinks(db, grant, issueKey)
      : []
  return {
    assigned: assigned
      ? db
          .select({
            id: issue.id,
            workspaceId: issue.workspaceId,
            title: issue.title,
            key: issue.key,
            projectId: project.id,
            project: project.name,
            status: status.name,
            color: status.color,
          })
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
              inArray(issue.workspaceId, accessibleIds(db, grant.actor)),
              eq(issue.assigneeId, grant.actor),
            ),
          )
          .orderBy(desc(issue.updatedAt), issue.id)
          .all()
      : null,
    backlinks: links,
    targets: current && (docs || detail) ? wikiTargets(db, grant, current.id) : [],
    library,
    sketches:
      current && (docs || detail)
        ? db
            .select({
              id: sketch.id,
              name: sketch.name,
              revision: sketch.revision,
              parentId: sketch.parentId,
            })
            .from(sketch)
            .where(and(eq(sketch.workspaceId, workspaceId), eq(sketch.projectId, current.id)))
            .orderBy(sketch.nameKey)
            .all()
        : [],
    ...inboxView(db, grant, inbox),
    todos: todos
      ? accessibleIds(db, grant.actor).flatMap((id) => todoView(db, { ...grant, workspaceId: id }))
      : [],
    projects,
    views: current ? projectViews(db, grant, current.id) : [],
    current,
    canManage: grant.canManage,
    statuses,
    ...data,
    detail,
  }
}
export type ProjectView = Awaited<ReturnType<typeof projectView>>

export async function projectAction(
  ctx: Context,
  workspaceId: string,
  command: Command,
  origin: Origin = { source: 'ui' },
): Promise<string> {
  const grant = await access(ctx, workspaceId)
  return applyProjectAction(ctx.db, grant, command, origin)
}
export function applyProjectAction(
  db: Context['db'],
  grant: ProjectAccess,
  command: Command,
  origin: Origin,
) {
  const { workspaceId } = grant
  const id = db.transaction((tx) => {
    const entityId = recordChange(tx, grant, command, origin, () =>
      applyCommand(tx, grant, command),
    )
    if ((command.action === 'editTodo' || command.action === 'todo') && command.fields.done)
      repeatTodo(tx, grant, entityId, origin)
    if (command.action === 'comment')
      indexLinks(tx, workspaceId, command.projectId, 'comment', entityId, command.body)
    if (
      (command.action === 'issue' || command.action === 'update') &&
      command.fields.body !== undefined
    )
      indexLinks(tx, workspaceId, command.projectId, 'issue', entityId, command.fields.body)
    return entityId
  })
  publishChange(db, workspaceId)
  return id
}

function applyCommand(tx: Tx, grant: ProjectAccess, command: Command) {
  const { workspaceId } = grant
  if (command.action === 'todo' || command.action === 'editTodo')
    return todoAction(tx, grant, command)
  if (command.action === 'comment') return addComment(tx, grant, command)
  if (command.action === 'link' || command.action === 'unlink')
    return linkIssues(tx, grant, command)
  if (command.action !== 'project' && command.action !== 'status')
    return issueAction(tx, grant, command)
  if (!grant.canManage) throw new WorkspaceError('Only owners and admins can manage projects.')
  if (command.action === 'status') {
    const { projectId, statusId, name, color, category } = command
    const scope = and(eq(status.workspaceId, workspaceId), eq(status.projectId, projectId))
    const existing = tx.select().from(status).where(scope).all()
    if (!existing.length) throw new WorkspaceError('Project not found.')
    if (existing.some((s) => s.id !== statusId && s.name.toLowerCase() === name.toLowerCase()))
      throw new WorkspaceError('Choose a different status name.')
    if (statusId) {
      const previous = existing.find((s) => s.id === statusId)
      if (!previous) throw new WorkspaceError('Status not found.')
      if (
        previous.category !== category &&
        !existing.some((s) => s.id !== statusId && s.category === previous.category)
      )
        throw new WorkspaceError('Keep at least one status in each category.')
      if (
        category !== previous.category &&
        tx
          .select({ id: issue.id })
          .from(issue)
          .innerJoin(
            externalReference,
            and(
              eq(externalReference.workspaceId, workspaceId),
              eq(externalReference.issueId, issue.id),
            ),
          )
          .where(
            and(
              eq(issue.workspaceId, workspaceId),
              eq(issue.projectId, projectId),
              eq(issue.statusId, statusId),
            ),
          )
          .get()
      )
        throw new WorkspaceError(
          'Change the connector mapping before moving this status to another category.',
        )
      tx.update(status)
        .set({ name, color, category })
        .where(and(scope, eq(status.id, statusId)))
        .run()
      return statusId
    }
    const id = randomUUID()
    tx.insert(status)
      .values({ id, workspaceId, projectId, name, color, category, position: existing.length })
      .run()
    return id
  }
  const { key, name, effortMode } = command
  if (
    tx
      .select()
      .from(project)
      .where(and(eq(project.workspaceId, workspaceId), eq(project.key, key)))
      .get()
  )
    throw new WorkspaceError('That key is already in use in this workspace.')
  const id = randomUUID()
  tx.insert(project).values({ id, workspaceId, key, name, effortMode, createdAt: new Date() }).run()
  tx.insert(status)
    .values(
      defaultStatuses.map(([name, category, color], position) => ({
        id: randomUUID(),
        workspaceId,
        projectId: id,
        name,
        category,
        color,
        position,
      })),
    )
    .run()
  return id
}
