import type { GrantCommand } from '../../lib/credentials'
import { apikey, oauthConsent, oauthRefreshToken, oauthAccessToken } from '../db/schema'
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { id } from '../../lib/project'
import { approval } from '../auth/oauth'
import type { Database } from '../auth/registration'
import { agentGrant, project } from '../db/schema'
import { access, memberAccess, WorkspaceError, type Context } from './workspaces'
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

export async function consent(
  ctx: Context,
  input: { workspaceId: string; query: string; accept?: boolean; projectId?: string },
) {
  const { workspaceId, actor } = await access(ctx, input.workspaceId)
  const params = new URLSearchParams(input.query)
  const clientId = z.string().min(1).parse(params.get('client_id'))
  const body = { oauth_query: input.query, client_id: clientId }
  const client = await ctx.auth.api.getOAuthClientPublicPrelogin({ body, headers: ctx.headers })
  const name = client.client_name || clientId
  const scopes = (params.get('scope') ?? '').split(' ')
  const redirect = params.get('redirect_uri')
  if (!redirect || !scopes.some((s) => s === 'read' || s === 'write'))
    throw new WorkspaceError('Invalid authorization request.')
  if (input.accept === undefined) return { name, scopes, redirect, clientId }
  checkProject(ctx.db, workspaceId, input.projectId)
  const grantId = randomUUID()
  const reference = JSON.stringify([workspaceId, grantId])
  const { url } = await approval.run(reference, () =>
    ctx.auth.api.oauth2Consent({
      headers: ctx.headers,
      body: { oauth_query: input.query, accept: input.accept! },
    }),
  )
  if (input.accept && new URL(url, ctx.env.TSUMIKI_URL).searchParams.has('code')) {
    ctx.db
      .insert(agentGrant)
      .values({
        id: grantId,
        userId: actor,
        workspaceId,
        projectId: input.projectId,
        name,
        source: 'mcp',
        credentialId: clientId,
        scopes,
        createdAt: new Date(),
      })
      .run()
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
  memberAccess(db, userId, workspaceId)
  const match = and(
    eq(agentGrant.workspaceId, workspaceId),
    eq(agentGrant.id, grantId),
    eq(agentGrant.userId, userId),
    eq(agentGrant.credentialId, credentialId),
    eq(agentGrant.source, source),
  )
  const grant = db.update(agentGrant).set({ lastUsedAt: new Date() }).where(match).returning().get()
  if (!grant) return null
  return {
    workspaceId,
    userId,
    projectId: grant.projectId,
    scopes: grant.scopes.filter((s) => scopes.includes(s)),
    origin: { source, clientName: grant.name },
  }
}

export async function grants(ctx: Context, input: GrantCommand) {
  const { db, auth } = ctx
  const { workspaceId, actor } = await access(ctx, input.workspaceId)
  const own = and(eq(agentGrant.workspaceId, workspaceId), eq(agentGrant.userId, actor))
  let secret: string | undefined
  if (input.action === 'create') {
    const { name, projectId } = input
    const scopes = [...new Set(input.scopes)]
    checkProject(db, workspaceId, projectId)
    const id = randomUUID()
    const key = await auth.api.createApiKey({
      body: { userId: actor, name, metadata: { grant: JSON.stringify([workspaceId, id]) } },
    })
    db.insert(agentGrant)
      .values({
        id,
        workspaceId,
        userId: actor,
        credentialId: key.id,
        source: 'api_key',
        name,
        projectId,
        scopes,
        createdAt: new Date(),
      })
      .run()
    secret = key.key
  } else if (input.action === 'revoke') {
    db.transaction((tx) => {
      const row = tx
        .delete(agentGrant)
        .where(and(own, eq(agentGrant.id, input.id)))
        .returning()
        .get()
      if (!row) throw new WorkspaceError('Grant unavailable.')
      if (row.source === 'api_key') {
        tx.delete(apikey)
          .where(and(eq(apikey.id, row.credentialId), eq(apikey.referenceId, actor)))
          .run()
      } else {
        const ref = JSON.stringify([workspaceId, row.id])
        for (const table of [oauthAccessToken, oauthRefreshToken, oauthConsent]) {
          tx.delete(table)
            .where(
              and(
                eq(table.userId, actor),
                eq(table.referenceId, ref),
                eq(table.clientId, row.credentialId),
              ),
            )
            .run()
        }
      }
    })
  }
  const entries = db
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
    .where(own)
    .all()
  return { endpoint: new URL('/mcp', ctx.env.TSUMIKI_URL).href, entries, secret }
}
