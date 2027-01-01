import { destinations } from '../domain/destinations'
import { flushDeliveries } from '../jobs/webhooks'
import { projectView } from '../domain/projects'
import { vi, test, expect } from 'vitest'
import { createHash, randomBytes } from 'node:crypto'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { handleAuth } from '../auth'
import { cookies, testInstance } from '../auth/test-support'
import { accountView, workspaceAction } from '../domain/workspaces'
import { projectAction } from '../domain/projects'
import { grants, consent } from '../domain/grants'
import { handleMcp } from './handler'
import { agentGrant } from '../db/schema'
import { removeMember } from '../domain/membership'
const base = 'http://localhost:3000'
const resource = base + '/mcp'
const metadataUrl = 'https://agent.example.org/client.json'
const redirect_uri = 'http://127.0.0.1:49173/callback'
const clientMetadata = {
  client_name: 'Test agent',
  redirect_uris: [redirect_uri],
  token_endpoint_auth_method: 'none',
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
}
// Keep client discovery, validation and token issuance real. Only substitute the remote document.
vi.mock('@better-auth/cimd/node', () => ({
  fetchClientMetadataResource: async (url: URL) =>
    String(url) === metadataUrl
      ? Response.json({ ...clientMetadata, client_id: metadataUrl })
      : new Response(null, { status: 404 }),
}))
test.each(['metadata URL', 'registration'])(
  'OAuth via %s binds the client to its project and delivers an attributed change',
  async (method) => {
    const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
    const ctx = { ...instance, headers: cookies(await instance.signup('alex@example.org')) }
    const workspaceId = (await accountView(ctx)).account!.active.id
    const projectId = await projectAction(ctx, workspaceId, {
      action: 'project',
      name: 'App',
      key: 'APP',
      effortMode: 'points',
    })
    await destinations(ctx, {
      action: 'create',
      workspaceId,
      scope: 'project',
      projectId,
      channel: 'discord',
      name: 'Release',
      events: ['agent'],
      url: 'https://discord.com/api/webhooks/1234567890/fake-token',
    })
    const get = (url: string, init?: RequestInit) =>
      handleAuth(new Request(new URL(url, base), init), ctx.auth)
    const challenge = await handleMcp(new Request(resource, { method: 'POST' }), ctx)
    expect(challenge.status).toBe(401)
    const wwwAuthenticate = challenge.headers.get('www-authenticate') ?? ''
    expect(wwwAuthenticate).toContain('oauth-protected-resource')
    expect(wwwAuthenticate).toContain('scope="read write offline_access"')
    for (const path of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
    ]) {
      const prm = await get(path)
      expect(prm.status).toBe(200)
      expect(await prm.json()).toMatchObject({
        resource,
        authorization_servers: [base + '/api/auth'],
        scopes_supported: ['read', 'write', 'offline_access'],
      })
    }
    const metadata = await (await get('/.well-known/oauth-authorization-server/api/auth')).json()
    expect(metadata).toMatchObject({
      client_id_metadata_document_supported: true,
      registration_endpoint: base + '/api/auth/oauth2/register',
    })
    let client_id = metadataUrl
    if (method === 'registration') {
      const registration = await get(metadata.registration_endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(clientMetadata),
      })
      if (!registration.ok) throw Error(await registration.text())
      client_id = (await registration.json()).client_id
    }
    const discoveredScope = wwwAuthenticate.match(/scope="([^"]+)"/)![1]
    const code_verifier = randomBytes(48).toString('base64url')
    const params = new URLSearchParams({
      response_type: 'code',
      client_id,
      redirect_uri,
      resource,
      scope: discoveredScope,
      state: 'test-state',
      code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
      code_challenge_method: 'S256',
    })
    const authorize = async () => {
      const response = await get(metadata.authorization_endpoint + '?' + params, {
        headers: ctx.headers,
      })
      const location = response.headers.get('location')
      if (!location) throw Error(await response.text())
      const url = new URL(location, base)
      expect(url.pathname, url.searchParams.get('error_description') ?? '').toBe('/authorize')
      return url.search.slice(1)
    }
    const query = await authorize()
    expect(await consent(ctx, { workspaceId, query })).toMatchObject({
      name: 'Test agent',
      scopes: ['read', 'write', 'offline_access'],
    })
    await expect(
      consent(ctx, { workspaceId, query: query.replace('read', 'write'), accept: true }),
    ).rejects.toThrow()
    await expect(consent(ctx, { workspaceId: 'other', query, accept: true })).rejects.toThrow()
    await expect(
      consent(ctx, { workspaceId, projectId: 'other', query, accept: true }),
    ).rejects.toThrow()
    expect((await consent(ctx, { workspaceId, query, accept: false })).url).toContain(
      'access_denied',
    )
    const result = await consent(ctx, {
      workspaceId,
      projectId,
      query: await authorize(),
      accept: true,
    })
    const code = new URL(result.url!, base).searchParams.get('code')!
    expect(code).toBeTruthy()
    const token = await get(metadata.token_endpoint, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier,
        client_id,
        redirect_uri,
        resource,
      }),
    })
    if (!token.ok) throw Error(await token.text())
    const refresh = (refresh_token: string) =>
      get(metadata.token_endpoint, {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id,
          refresh_token,
          resource,
        }),
      })
    const original = await token.json()
    const refreshed = await refresh(original.refresh_token)
    expect(refreshed.ok).toBe(true)
    const { access_token, refresh_token } = await refreshed.json()
    expect(refresh_token).toBeTruthy()
    const client = new Client({ name: 'Test agent', version: '1' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(resource), {
        requestInit: { headers: { authorization: 'Bearer ' + access_token } },
        fetch: async (url, init) => handleMcp(new Request(url, init), ctx),
      }),
    )
    try {
      expect(
        (await client.callTool({ name: 'create_issue', arguments: { projectId, title: 'Test' } }))
          .isError,
      ).toBeFalsy()
      expect(
        (await client.callTool({ name: 'create_issue', arguments: { title: 'Forbidden' } }))
          .isError,
      ).toBe(true)
      const view = await projectView(ctx, { workspaceId, projectId })
      const review = view.statuses.find((s) => s.name === 'Review')!
      expect(
        (
          await client.callTool({
            name: 'update_issue',
            arguments: { issueId: 'APP-1', statusId: review.id },
          })
        ).isError,
      ).toBeFalsy()
      const issueId = view.issues[0].id
      const history = (await projectView(ctx, { workspaceId, projectId, issueId })).detail!.history
      expect(history).toContainEqual(
        expect.objectContaining({
          source: 'mcp',
          clientName: 'Test agent',
          after: { statusId: review.id },
        }),
      )
      const transport = vi.fn(async () => {})
      const start = Math.min(...history.map((h) => h.createdAt.getTime()))
      await flushDeliveries(ctx.db, ctx.env, new Date(start + 179999), transport)
      expect(transport).not.toHaveBeenCalled()
      await flushDeliveries(ctx.db, ctx.env, new Date(start + 180000), transport)
      expect(transport).toHaveBeenCalledOnce()
      expect(transport).toHaveBeenCalledWith(expect.any(URL), {
        allowed_mentions: { parse: [] },
        embeds: [
          {
            title: 'APP-1 · Test',
            color: parseInt(review.color.slice(1), 16),
            url: base + '/issues?project=' + projectId + '&issue=' + issueId,
            description: expect.stringContaining('via Test agent moved from Todo to Review'),
          },
        ],
      })
      await authorize()
      const [grant] = (await grants(ctx, { action: 'list', workspaceId })).entries
      expect(grant.name).toBe('Test agent')
      await grants(ctx, { action: 'revoke', workspaceId, id: grant.id })
      expect((await refresh(refresh_token)).ok).toBe(false)
      expect(
        (
          await handleMcp(
            new Request(resource, {
              method: 'POST',
              headers: { authorization: 'Bearer ' + access_token },
            }),
            ctx,
          )
        ).status,
      ).toBe(401)
    } finally {
      await client.close()
    }
  },
)

test('PRM-discovered scopes issue rotating refresh tokens that replay retries and survive sign-out', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const signup = await instance.signup('alex@example.org')
  const ctx = { ...instance, headers: cookies(signup) }
  const workspaceId = (await accountView(ctx)).account!.active.id
  const get = (url: string, init?: RequestInit) =>
    handleAuth(new Request(new URL(url, base), init), ctx.auth)

  const prm = await (await get('/.well-known/oauth-protected-resource/mcp')).json()
  expect(prm.scopes_supported).toEqual(['read', 'write', 'offline_access'])
  const metadata = await (await get('/.well-known/oauth-authorization-server/api/auth')).json()
  const registration = await get(metadata.registration_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...clientMetadata, scope: 'read write' }),
  })
  expect(registration.ok).toBe(true)
  const { client_id } = await registration.json()

  const code_verifier = randomBytes(48).toString('base64url')
  const authorize = async (scope: string) => {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id,
      redirect_uri,
      resource,
      scope,
      state: 'prm-state',
      code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
      code_challenge_method: 'S256',
    })
    const response = await get(metadata.authorization_endpoint + '?' + params, {
      headers: ctx.headers,
    })
    const location = response.headers.get('location')
    if (!location) throw Error(await response.text())
    return new URL(location, base).search.slice(1)
  }

  // Clients that append offline_access on top of PRM scopes still get deduplicated consent scopes.
  const duplicateQuery = await authorize([...prm.scopes_supported, 'offline_access'].join(' '))
  expect(await consent(ctx, { workspaceId, query: duplicateQuery })).toMatchObject({
    scopes: ['read', 'write', 'offline_access'],
  })

  const query = await authorize(prm.scopes_supported.join(' '))
  // Approved for a second workspace too, and its tokens end with the grant wherever it is revoked.
  await workspaceAction(ctx, { action: 'create', name: 'Work' })
  const second = (await accountView(ctx)).account!.active.id
  await workspaceAction(ctx, { action: 'switch', workspaceId })
  await expect(
    consent(ctx, { workspaceId, workspaceIds: [workspaceId, 'other'], query, accept: true }),
  ).rejects.toThrow()
  const approved = await consent(ctx, {
    workspaceId,
    workspaceIds: [workspaceId, second],
    query,
    accept: true,
  })
  const code = new URL(approved.url!, base).searchParams.get('code')!
  const tokenResponse = await get(metadata.token_endpoint, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier,
      client_id,
      redirect_uri,
      resource,
    }),
  })
  expect(tokenResponse.ok).toBe(true)
  const granted = await tokenResponse.json()
  expect(granted.refresh_token).toBeTruthy()

  // Browser sign-out must not revoke an offline_access refresh token.
  expect((await instance.send('sign-out', {}, ctx.headers)).ok).toBe(true)

  const refresh = (refresh_token: string) =>
    get(metadata.token_endpoint, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id,
        refresh_token,
        resource,
      }),
    })

  const first = await refresh(granted.refresh_token)
  expect(first.ok).toBe(true)
  const rotated = await first.json()
  expect(rotated.access_token).toBeTruthy()
  expect(rotated.refresh_token).toBeTruthy()
  expect(rotated.refresh_token).not.toBe(granted.refresh_token)

  // A retried refresh within the 30s overlap window recovers the rotated tokens instead of revoking.
  const retry = await refresh(granted.refresh_token)
  expect(retry.ok).toBe(true)
  expect(await retry.json()).toMatchObject({
    access_token: rotated.access_token,
    refresh_token: rotated.refresh_token,
  })

  const mcpResponse = await handleMcp(
    new Request(resource, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + rotated.access_token,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }),
    ctx,
  )
  expect(mcpResponse.status).toBe(200)

  const row = ctx.db.select().from(agentGrant).get()!
  ctx.db.transaction((tx) => removeMember(tx, workspaceId, row.userId, row.userId))
  const kept = await refresh(rotated.refresh_token)
  expect(kept.ok).toBe(true)
  ctx.db.transaction((tx) => removeMember(tx, second, row.userId, row.userId))
  expect((await refresh((await kept.json()).refresh_token)).ok).toBe(false)
})
