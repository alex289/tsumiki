import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { jwt } from 'better-auth/plugins'
import { mcp } from '@better-auth/mcp'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'

// Only the server-side consent action sets this for the duration of a single approval.
// A fresh reference on authorization prevents implicit reuse across workspaces.
export const approval = new AsyncLocalStorage<string>()
export const mcpScopes = ['read', 'write', 'offline_access']

export function oauthPlugins(url: string) {
  return [
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource: new URL('/mcp', url).href,
      loginPage: '/authorize',
      consentPage: '/authorize',
      scopes: mcpScopes,
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      allowPublicClientPrelogin: true,
      clientRegistrationDefaultApplicationType: 'infer',
      clientRegistrationDefaultScopes: mcpScopes,
      grantTypes: ['authorization_code', 'refresh_token'],
      postLogin: {
        page: '/authorize',
        shouldRedirect: () => false,
        consentReferenceId: () => approval.getStore() ?? randomUUID(),
      },
      customAccessTokenClaims: ({ referenceId }) => ({ grant: referenceId }),
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
  ] as const
}
