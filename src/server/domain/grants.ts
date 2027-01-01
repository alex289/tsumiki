import type { GrantCommand } from '../../lib/credentials'
import { ownGrant, revokeGrant } from './membership'
import { randomUUID } from 'node:crypto'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { id } from '../../lib/project'
import { approval } from '../auth/oauth'
import type { Database } from '../auth/registration'
import { agentGrant, agentGrantWorkspace, organization, project } from '../db/schema'
import { access, accessibleIds, memberAccess, WorkspaceError, type Context } from './workspaces'
import type { Agent } from './agents'

export function checkProject(db: Database, workspaceId: string, projectId?: string) {
  if (
    projectId &&
    !db
      .select({ id: project.id })
      .from(project)
      .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
      .get()
  )
    throw new WorkspaceError('Project unavailable.')
}

// The user has to be a member of every workspace the credential gets access to.
function checkAccess(db: Database, actor: string, workspaceIds: string[], projectId?: string) {
  for (const workspaceId of workspaceIds) memberAccess(db, actor, workspaceId)
  if (!projectId) return
  if (workspaceIds.length !== 1)
    throw new WorkspaceError('A project limit needs exactly one workspace.')
  checkProject(db, workspaceIds[0], projectId)
}

function saveGrant(
  db: Database,
  values: Omit<typeof agentGrant.$inferInsert, 'workspaceId' | 'createdAt'>,
  workspaceIds: string[],
) {
  db.transaction((tx) => {
    tx.insert(agentGrant)
      .values({ ...values, workspaceId: workspaceIds[0], createdAt: new Date() })
      .run()
    tx.insert(agentGrantWorkspace)
      .values(workspaceIds.map((workspaceId) => ({ workspaceId, grantId: values.id })))
      .run()
  })
}

export async function consent(
  ctx: Context,
  input: {
    workspaceId: string
    query: string
    accept?: boolean
    workspaceIds?: string[]
    projectId?: string
  },
) {
  const { workspaceId, actor } = await access(ctx, input.workspaceId)
  const params = new URLSearchParams(input.query)
  const clientId = z.string().min(1).parse(params.get('client_id'))
  const body = { oauth_query: input.query, client_id: clientId }
  const client = await ctx.auth.api.getOAuthClientPublicPrelogin({ body, headers: ctx.headers })
  const name = client.client_name || clientId
  const scopes = [...new Set((params.get('scope') ?? '').split(' ').filter(Boolean))]
  const redirect = params.get('redirect_uri')
  if (!redirect || !scopes.some((s) => s === 'read' || s === 'write'))
    throw new WorkspaceError('Invalid authorization request.')
  if (input.accept === undefined) return { name, scopes, redirect, clientId }
  const workspaceIds = [...new Set(input.workspaceIds ?? [workspaceId])]
  checkAccess(ctx.db, actor, workspaceIds, input.projectId)
  const grantId = randomUUID()
  const reference = JSON.stringify([workspaceIds[0], grantId])
  const { url } = await approval.run(reference, () =>
    ctx.auth.api.oauth2Consent({
      headers: ctx.headers,
      body: { oauth_query: input.query, accept: input.accept! },
    }),
  )
  // The member may have been removed in the meantime.
  checkAccess(ctx.db, actor, workspaceIds, input.projectId)
  if (input.accept && new URL(url, ctx.env.TSUMIKI_URL).searchParams.has('code')) {
    saveGrant(
      ctx.db,
      {
        id: grantId,
        userId: actor,
        projectId: input.projectId,
        name,
        source: 'mcp',
        credentialId: clientId,
        scopes,
      },
      workspaceIds,
    )
  }
  return { url }
}

export function resolveGrant(
  db: Database,
  source: Agent['origin']['source'],
  userId: string,
  credentialId: string,
  reference: string,
  scopes: string[],
): Agent | null {
  const [workspaceId, grantId] = z.tuple([id, id]).parse(JSON.parse(reference))
  const match = and(
    eq(agentGrant.workspaceId, workspaceId),
    eq(agentGrant.id, grantId),
    eq(agentGrant.userId, userId),
    eq(agentGrant.credentialId, credentialId),
    eq(agentGrant.source, source),
  )
  const grant = db.select().from(agentGrant).where(match).get()
  if (!grant) return null
  const workspaceIds = db
    .select({ id: agentGrantWorkspace.workspaceId })
    .from(agentGrantWorkspace)
    .where(
      and(
        eq(agentGrantWorkspace.grantId, grant.id),
        inArray(agentGrantWorkspace.workspaceId, accessibleIds(db, userId)),
      ),
    )
    .all()
    .map((row) => row.id)
  if (!workspaceIds.length) return null
  db.update(agentGrant).set({ lastUsedAt: new Date() }).where(match).run()
  return {
    workspaceIds,
    userId,
    projectId: grant.projectId,
    scopes: grant.scopes.filter((s) => scopes.includes(s)),
    origin: { source, clientName: grant.name },
  }
}

export async function grants(ctx: Context, input: GrantCommand) {
  const { db, auth } = ctx
  const { workspaceId, actor } = await access(ctx, input.workspaceId)
  let secret: string | undefined
  if (input.action === 'create') {
    const { name, projectId } = input
    const scopes = [...new Set(input.scopes)]
    const workspaceIds = [...new Set(input.workspaceIds ?? [workspaceId])]
    checkAccess(db, actor, workspaceIds, projectId)
    const id = randomUUID()
    const key = await auth.api.createApiKey({
      body: { userId: actor, name, metadata: { grant: JSON.stringify([workspaceIds[0], id]) } },
    })
    // The member may have been removed in the meantime.
    checkAccess(db, actor, workspaceIds, projectId)
    saveGrant(
      db,
      { id, userId: actor, credentialId: key.id, source: 'api_key', name, projectId, scopes },
      workspaceIds,
    )
    secret = key.key
  } else if (input.action === 'access') {
    const { id, projectId } = input
    const workspaceIds = [...new Set(input.workspaceIds)]
    db.transaction((tx) => {
      if (!ownGrant(tx, workspaceId, actor, id)) throw new WorkspaceError('Grant unavailable.')
      checkAccess(db, actor, workspaceIds, projectId)
      tx.update(agentGrant)
        .set({ projectId: projectId ?? null })
        .where(eq(agentGrant.id, id))
        .run()
      tx.delete(agentGrantWorkspace).where(eq(agentGrantWorkspace.grantId, id)).run()
      tx.insert(agentGrantWorkspace)
        .values(workspaceIds.map((workspaceId) => ({ workspaceId, grantId: id })))
        .run()
    })
  } else if (input.action === 'revoke') {
    db.transaction((tx) => {
      if (!revokeGrant(tx, workspaceId, actor, input.id))
        throw new WorkspaceError('Grant unavailable.')
    })
  }
  const rows = db
    .select({
      id: agentGrant.id,
      name: agentGrant.name,
      source: agentGrant.source,
      scopes: agentGrant.scopes,
      projectId: agentGrant.projectId,
      createdAt: agentGrant.createdAt,
      lastUsedAt: agentGrant.lastUsedAt,
    })
    .from(agentGrant)
    .innerJoin(agentGrantWorkspace, eq(agentGrantWorkspace.grantId, agentGrant.id))
    .where(and(eq(agentGrantWorkspace.workspaceId, workspaceId), eq(agentGrant.userId, actor)))
    .all()
  const covered = db
    .select({
      grantId: agentGrantWorkspace.grantId,
      id: organization.id,
      name: organization.name,
    })
    .from(agentGrantWorkspace)
    .innerJoin(organization, eq(organization.id, agentGrantWorkspace.workspaceId))
    .where(
      and(
        inArray(
          agentGrantWorkspace.grantId,
          rows.map((row) => row.id),
        ),
        inArray(organization.id, accessibleIds(db, actor)),
      ),
    )
    .orderBy(organization.createdAt)
    .all()
  const entries = rows.map((row) => ({
    ...row,
    workspaces: covered.filter((w) => w.grantId === row.id).map(({ id, name }) => ({ id, name })),
  }))
  return { endpoint: new URL('/mcp', ctx.env.TSUMIKI_URL).href, entries, secret }
}
