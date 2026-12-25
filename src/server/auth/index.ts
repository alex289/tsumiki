import { personalId } from '../domain/personal'
import { apiKey } from '@better-auth/api-key'
import { mcpScopes, oauthPlugins } from './oauth'
import { randomUUID } from 'node:crypto'
import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { betterAuth } from 'better-auth'
import { getOAuthState } from 'better-auth/api'
import { genericOAuth, lastLoginMethod, organization } from 'better-auth/plugins'
import { z } from 'zod'
import { getDatabase } from '../db/client'
import * as schema from '../db/schema'
import { passkeys } from './passkeys'
import { readEnv } from '../env'
import { authorizeRegistration, type Database, type Environment } from './registration'

// Browsers load the image straight from the provider, so only plain web addresses are kept.
const pictureUrl = z.url({ protocol: /^https?$/ }).max(2048)
function profileImage(picture: unknown) {
  return pictureUrl.safeParse(picture).data
}

export function createAuth(db: Database, env: Environment) {
  const oidc = env.oidcProviders.length
    ? [
        genericOAuth({
          config: env.oidcProviders.map(({ id, name, issuer, clientId, clientSecret }) => ({
            providerId: id,
            name,
            clientId,
            clientSecret,
            discoveryUrl: issuer.replace(/\/$/, '') + '/.well-known/openid-configuration',
            scopes: ['openid', 'profile', 'email'],
            pkce: true,
            requireIdTokenVerification: true,
            // Refreshes the profile image. The update hook below keeps all other fields.
            overrideUserInfo: true,
            mapProfileToUser: (profile) => ({ image: profileImage(profile.picture) }),
          })),
        }),
      ]
    : []
  return betterAuth({
    appName: 'Tsumiki',
    disabledPaths: ['/token'],
    secret: env.TSUMIKI_SECRET,
    baseURL: env.TSUMIKI_URL,
    database: drizzleAdapter(db, { provider: 'sqlite', schema }),
    telemetry: { enabled: false },
    // The login screen explains a failed sign-in.
    onAPIError: { errorURL: env.TSUMIKI_URL },
    advanced: { ipAddress: { trustedProxies: env.TSUMIKI_TRUSTED_PROXIES } },
    emailAndPassword: { enabled: false },
    account: { encryptOAuthTokens: true, accountLinking: { enabled: false } },
    user: {
      additionalFields: {
        instanceAdmin: { type: 'boolean', input: false, defaultValue: false },
        initialUser: { type: 'boolean', input: false, returned: false, required: false },
        timeZone: { type: 'string', input: false, defaultValue: 'UTC' },
      },
    },
    plugins: [
      passkeys(db, env),
      apiKey({
        enableMetadata: true,
        defaultPrefix: 'tsk_',
        enableSessionForAPIKeys: false,
        // The plugin otherwise allows ten requests per key and day.
        rateLimit: { enabled: false },
      }),
      ...oauthPlugins(env.TSUMIKI_URL),
      organization({
        requireEmailVerificationOnInvitation: false,
        // A new invitation replaces the old link, including the role it granted.
        cancelPendingInvitationsOnReInvite: true,
      }),
      ...oidc,
      // Only a cookie in this browser. OIDC sign-ins are stored under their provider ID.
      lastLoginMethod({
        customResolveMethod: (ctx) =>
          ctx.path === '/passkey/verify-registration' ? 'passkey' : null,
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const isOidc =
              ctx?.path === '/callback/:id' &&
              env.oidcProviders.some((provider) => provider.id === ctx.params?.id)
            return authorizeRegistration(
              db,
              env,
              user.email,
              isOidc,
              isOidc ? await getOAuthState() : ctx?.body?.response?.registration,
            )
          },
          after: async (user) => {
            db.transaction((tx) => {
              const id = personalId(user.id)
              const createdAt = new Date()
              tx.insert(schema.organization)
                .values({
                  id,
                  name: 'Personal',
                  slug: id,
                  personalOwnerId: user.id,
                  createdAt,
                })
                .run()
              tx.insert(schema.member)
                .values({
                  id: randomUUID(),
                  organizationId: id,
                  userId: user.id,
                  role: 'owner',
                  createdAt,
                })
                .run()
            })
          },
        },
        update: {
          before: async (user, ctx) => {
            // Name and email belong to the Tsumiki profile once the account exists.
            if (ctx?.path === '/callback/:id' && 'name' in user)
              return { data: { name: undefined, email: undefined, emailVerified: undefined } }
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            return { data: { activeOrganizationId: personalId(session.userId) } }
          },
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>
let auth: Auth | undefined
export function getAuth() {
  return (auth ??= createAuth(getDatabase(), readEnv()))
}

const protectedResourceMetadataPaths = new Set([
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-protected-resource/mcp',
])

// @better-auth/mcp strips offline_access from Protected Resource Metadata, so clients that read
// scopes only from PRM never request refresh tokens.
async function advertiseOfflineAccess(response: Response): Promise<Response> {
  if (response.status !== 200) return response
  const body = await response.text()
  let metadata: unknown
  try {
    metadata = JSON.parse(body)
  } catch {
    return new Response(body, { status: response.status, headers: response.headers })
  }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return new Response(body, { status: response.status, headers: response.headers })
  }
  const record = metadata as Record<string, unknown>
  const scopes = Array.isArray(record.scopes_supported)
    ? record.scopes_supported.filter((scope): scope is string => typeof scope === 'string')
    : []
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  return new Response(
    JSON.stringify({
      ...record,
      scopes_supported: [...new Set([...scopes, ...mcpScopes])],
    }),
    { status: response.status, headers },
  )
}

// Organization and profile changes go through the workspace domain, never the raw plugin routes.
export async function handleAuth(request: Request, service: Auth = getAuth()) {
  const path = new URL(request.url).pathname
  // Accept JSON POSTs so registration details stay out of URLs and access logs.
  if (request.method === 'POST' && path === '/api/auth/passkey/generate-register-options') {
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
      return new Response(null, { status: 415 })
    return service.api.generatePasskeyRegistrationOptions({
      request,
      headers: request.headers,
      asResponse: true,
    })
  }
  if (
    (request.method === 'GET' &&
      [
        '/api/auth/oauth2/authorize',
        '/api/auth/jwks',
        '/api/auth/.well-known/openid-configuration',
        '/api/auth/.well-known/oauth-authorization-server',
        '/.well-known/oauth-authorization-server/api/auth',
        '/.well-known/oauth-protected-resource',
        '/.well-known/oauth-protected-resource/mcp',
      ].includes(path)) ||
    (request.method === 'GET' && path === '/api/auth/passkey/generate-authenticate-options') ||
    (request.method === 'POST' &&
      [
        '/api/auth/passkey/verify-registration',
        '/api/auth/oauth2/register',
        '/api/auth/oauth2/token',
        '/api/auth/oauth2/revoke',
        '/api/auth/passkey/verify-authentication',
        '/api/auth/sign-out',
        '/api/auth/sign-in/social',
      ].includes(path)) ||
    /^\/api\/auth\/callback\/\d+$/.test(path)
  ) {
    const response = await service.handler(request)
    if (request.method === 'GET' && protectedResourceMetadataPaths.has(path)) {
      return advertiseOfflineAccess(response)
    }
    return response
  }
  return new Response(null, { status: 404 })
}
