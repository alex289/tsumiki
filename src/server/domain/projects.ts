import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { project } from '../db/schema'
import type { Command, ProjectQuery } from '../../lib/project'
import { type Context, requireWorkspace, WorkspaceError } from './workspaces'

async function access({ auth, headers, db }: Context, workspaceId: string) {
  const session = await auth.api.getSession({ headers })
  if (!session) throw new WorkspaceError('Sign in to continue.')
  const active = requireWorkspace(db, session, workspaceId)
  return { actor: session.user.id, canManage: active.role === 'owner' || active.role === 'admin' }
}

export async function projectView(ctx: Context, { workspaceId, projectId }: ProjectQuery) {
  const { canManage } = await access(ctx, workspaceId)
  const { db } = ctx
  const projects = db
    .select()
    .from(project)
    .where(eq(project.workspaceId, workspaceId))
    .orderBy(project.createdAt)
    .all()
  const current = projectId ? projects.find((p) => p.id === projectId) : projects[0]
  return { projects, current, canManage }
}
export type ProjectView = Awaited<ReturnType<typeof projectView>>

export async function projectAction(
  ctx: Context,
  workspaceId: string,
  command: Command,
): Promise<string> {
  const { canManage } = await access(ctx, workspaceId)
  const { db } = ctx
  return db.transaction((tx) => {
    if (!canManage) throw new WorkspaceError('Only owners and admins can manage projects.')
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
    tx.insert(project)
      .values({ id, workspaceId, key, name, effortMode, createdAt: new Date() })
      .run()
    return id
  })
}
