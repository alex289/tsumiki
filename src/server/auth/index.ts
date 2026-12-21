import { apiKey } from '@better-auth/api-key'
import { oauthPlugins } from './oauth'
import { randomUUID } from 'node:crypto'
import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { betterAuth } from 'better-auth'
import { getOAuthState } from 'better-auth/api'
import { genericOAuth, organization } from 'better-auth/plugins'
import { getDatabase } from '../db/client'
import * as schema from '../db/schema'
import { passkeys } from './passkeys'
import { readEnv } from '../env'
import { authorizeRegistration, type Database, type Environment } from './registration'

// Better Auth can create a session before the deferred user.create.after hook runs.
const personalId = (userId: string) => `personal-${userId}`

export function createAuth(db: Database, env: Environment) {
  const {
    TSUMIKI_OIDC_ISSUER: issuer,
    TSUMIKI_OIDC_CLIENT_ID: clientId,
    TSUMIKI_OIDC_CLIENT_SECRET: clientSecret,
  } = env
  const oidc =
    issuer && clientId && clientSecret
      ? [
          genericOAuth({
            config: [
              {
                providerId: 'oidc',
                clientId,
                clientSecret,
                discoveryUrl: issuer.replace(/\/$/, '') + '/.well-known/openid-configuration',
                scopes: ['openid', 'profile', 'email'],
                pkce: true,
                requireIdTokenVerification: true,
              },
            ],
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
      apiKey({ enableMetadata: true, defaultPrefix: 'tsk_', enableSessionForAPIKeys: false }),
      ...oauthPlugins(env.TSUMIKI_URL),
      organization({ requireEmailVerificationOnInvitation: false }),
      ...oidc,
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const isOidc = ctx?.path === '/callback/:id' && ctx.params?.id === 'oidc'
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

// Organization and profile changes go through the workspace domain, never the raw plugin routes.
export function handleAuth(request: Request, service: Auth = getAuth()) {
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
    path === '/api/auth/callback/oidc'
  ) {
    return service.handler(request)
  }
  return new Response(null, { status: 404 })
}
