// Loaded only by the Playwright dev server. No test credentials leave the process.
import { generateKeyPairSync, sign } from 'node:crypto'

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
// The test passes the nonce and the profile of the person signing in as the authorization code.
async function identityProvider(url, input, init) {
  const { origin, pathname } = url
  if (pathname === '/.well-known/openid-configuration')
    return Response.json({
      issuer: origin,
      authorization_endpoint: origin + '/authorize',
      token_endpoint: origin + '/token',
      jwks_uri: origin + '/jwks',
      id_token_signing_alg_values_supported: ['RS256'],
    })
  if (pathname === '/jwks')
    return Response.json({
      keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'fixture', alg: 'RS256' }],
    })
  if (pathname !== '/token') return new Response(null, { status: 404 })
  const body = new URLSearchParams(await new Request(input, init).text())
  const now = Math.floor(Date.now() / 1000)
  const claims = { ...JSON.parse(body.get('code')), iss: origin, aud: 'tsumiki' }
  const payload =
    encode({ alg: 'RS256', kid: 'fixture' }) + '.' + encode({ ...claims, iat: now, exp: now + 60 })
  const id_token =
    payload + '.' + sign('sha256', Buffer.from(payload), privateKey).toString('base64url')
  return Response.json({ access_token: 'fixture', token_type: 'Bearer', id_token })
}

const original = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.hostname.endsWith('.fixture.example')) return identityProvider(url, input, init)
  if (url.hostname === 'api.github.com') {
    if (init?.headers?.Authorization !== 'Bearer fixture-pat')
      return new Response(null, { status: 401 })
    if (url.pathname === '/repos/fixture/web')
      return Response.json({ id: 42, full_name: 'fixture/web' })
    if (url.pathname === '/repos/fixture/web/issues')
      return Response.json([
        {
          id: 52,
          number: 8,
          title: 'Imported issue',
          state: 'open',
          body: 'Read only',
          labels: [{ name: 'Upstream', color: '777777' }],
          assignees: [{ login: 'contributor' }],
          milestone: { due_on: '2029-01-03T08:00:00Z' },
        },
      ])
    return new Response(null, { status: 404 })
  }
  if (url.hostname === 'dev.azure.com') {
    if (init?.headers?.Authorization !== 'Basic ' + Buffer.from(':fixture-pat').toString('base64'))
      return new Response(null, { status: 401 })
    if (url.pathname === '/fixture/_apis/projects/web')
      return Response.json({ id: '8847d451-4ed8-4430-b031-6cb3a02c27a2', name: 'web' })
    if (url.pathname === '/fixture/web/_apis/wit/wiql')
      // Nothing is assigned to the owner of the token.
      return Response.json({ workItems: init.body.includes('@Me') ? [] : [{ id: 15 }] })
    if (url.pathname === '/fixture/web/_apis/wit/workitemsbatch')
      return Response.json({
        value: [
          {
            id: 15,
            fields: {
              'System.TeamProject': 'web',
              'System.Title': 'Write guide',
              'System.State': 'In review',
              'System.Description': '<p>Ready to <b>ship</b></p>',
              'Microsoft.VSTS.Scheduling.DueDate': '2029-01-03T08:00:00Z',
            },
          },
        ],
      })
    return new Response(null, { status: 404 })
  }
  return original(input, init)
}
