import { publishChange } from './events'
import { recordChange, type Origin } from './activity'
import type { Tx } from './issues'
import { issueDetails, linkIssues, addComment } from './issue-details'
import { issueView, issueAction, todoAction, todoView } from './issues'
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { project, status } from '../db/schema'
import { defaultStatuses, type Command, type ProjectQuery } from '../../lib/project'
import { accessibleIds, type Context, requireWorkspace, WorkspaceError } from './workspaces'

const authorized = Symbol()
export type ProjectAccess = Awaited<ReturnType<typeof access>>
async function access({ auth, headers, db }: Context, workspaceId: string) {
  const session = await auth.api.getSession({ headers })
  if (!session) throw new WorkspaceError('Sign in to continue.')
  const active = requireWorkspace(db, session, workspaceId)
  return {
    [authorized]: true,
    workspaceId,
    actor: session.user.id,
    canManage: active.role === 'owner' || active.role === 'admin',
  }
}

export async function projectView(
  ctx: Context,
  { workspaceId, projectId, issueId, todos }: ProjectQuery,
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
  return {
    todos: todos
      ? accessibleIds(db, grant.actor).flatMap((id) => todoView(db, { ...grant, workspaceId: id }))
      : [],
    projects,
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
  const { db } = ctx
  const id = db.transaction((tx) =>
    recordChange(tx, grant, command, origin, () => applyCommand(tx, grant, command)),
  )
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
