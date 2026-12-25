import { requireMcpAuth } from '@better-auth/mcp'
import { z } from 'zod'
import { getAuth } from '../auth'
import { mcpScopes } from '../auth/oauth'
import { getDatabase } from '../db/client'
import { resolveGrant } from '../domain/grants'
import type { Context } from '../domain/workspaces'
import { readEnv } from '../env'
import { serveTools } from './server'

const claims = z.object({ sub: z.string(), azp: z.string(), grant: z.string(), scope: z.string() })
export async function handleMcp(
  request: Request,
  { auth, db, env }: Omit<Context, 'headers'> = {
    auth: getAuth(),
    db: getDatabase(),
    env: readEnv(),
  },
) {
  const origin = request.headers.get('origin')
  const resource = new URL('/mcp', env.TSUMIKI_URL)
  if (origin && origin !== resource.origin) return new Response(null, { status: 403 })
  const key = request.headers.get('authorization')?.match(/^Bearer (tsk_\S{1,256})$/i)?.[1]
  if (key) {
    const result = await auth.api.verifyApiKey({ body: { key } })
    const metadata = z.object({ grant: z.string() }).safeParse(result.key?.metadata)
    if (result.valid && result.key && metadata.success) {
      try {
        const agent = resolveGrant(
          db,
          'api_key',
          result.key.referenceId,
          result.key.id,
          metadata.data.grant,
          ['read', 'write'],
        )
        if (agent) return serveTools(request, db, agent)
      } catch {
        /* Revoked membership or invalid binding. */
      }
    }
    return new Response(null, {
      status: 401,
      headers: { 'WWW-Authenticate': 'Bearer error="invalid_token"' },
    })
  }
  return requireMcpAuth(
    auth,
    (req, token) => {
      const data = claims.safeParse(token)
      if (data.success) {
        const { sub, azp, grant, scope } = data.data
        try {
          const agent = resolveGrant(db, 'mcp', sub, azp, grant, scope.split(' '))
          if (agent) return serveTools(req, db, agent)
        } catch {
          /* Revoked membership or invalid binding. */
        }
      }
      return new Response(null, {
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer error="invalid_token"' },
      })
    },
    { resource: resource.href, challengeScopes: mcpScopes },
  )(request)
}
