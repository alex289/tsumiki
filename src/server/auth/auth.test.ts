import { generateKeyPairSync, sign } from 'node:crypto'
import { handleAuth } from './index'
import { expect, test, vi } from 'vitest'
import { account, member, organization, passkey, user, verification } from '../db/schema'
import { cookies, registrationResponse, testInstance } from './test-support'
import { authorizeRegistration } from './registration'

test('invite-only bootstrap needs the setup token and cannot reuse it', async () => {
  const { env, auth, signup, db } = testInstance()
  const email = 'alice@example.org'
  expect((await signup(email)).status).toBe(403)
  expect((await signup(email, { setupToken: 'wrong' })).status).toBe(403)
  const setupToken = env.TSUMIKI_SETUP_TOKEN
  const result = await signup(email, { setupToken })
  expect(result.status).toBe(200)
  const session = await auth.api.getSession({ headers: cookies(result) })
  expect(session?.user.instanceAdmin).toBe(true)
  expect(session?.session.activeOrganizationId).toBe(db.select().from(organization).get()?.id)
  expect((await signup('bob@example.org', { setupToken })).status).toBe(403)
  expect(db.select().from(user).all()).toHaveLength(1)
})
test('concurrent setup attempts provision only one admin', async () => {
  const { env, signup, db } = testInstance()
  const responses = await Promise.all(
    ['one', 'two'].map((name) =>
      signup(name + '@example.org', { setupToken: env.TSUMIKI_SETUP_TOKEN }),
    ),
  )
  expect(responses.filter((r) => r.ok)).toHaveLength(1)
  expect(db.select().from(user).all()).toHaveLength(1)
})
test('open registration creates independent owners and passkey sessions', async () => {
  const { auth, send, signup, db } = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const email = 'bob@example.org'
  expect((await signup('alice@example.org')).ok).toBe(true)
  expect((await signup(email, { instanceAdmin: true, initialUser: true })).status).toBe(400)
  const result = await signup(email)
  expect(result.status).toBe(200)
  const current = await auth.api.getSession({ headers: cookies(result) })
  expect(current?.user.instanceAdmin).toBe(false)
  expect(
    db
      .select()
      .from(member)
      .all()
      .map((row) => row.role),
  ).toEqual(['owner', 'owner'])
  expect(db.select().from(organization).all()).toHaveLength(2)
  expect((await send('organization/invite-member', {}, cookies(result))).status).toBe(404)
  expect((await send('sign-out', {}, cookies(result))).ok).toBe(true)
  expect(await auth.api.getSession({ headers: cookies(result) })).toBeNull()
  expect(db.select().from(account).all()).toHaveLength(0)
  expect(db.select().from(passkey).all()).toHaveLength(2)
  expect((await signup(email.toUpperCase())).status).toBe(403)
  for (const path of ['sign-up/email', 'sign-in/email', 'set-password', 'request-password-reset']) {
    expect((await send(path, { email, password: 'password-for-test' })).status).toBe(404)
  }
})

test('setup is checked again after verification and its secret stays out of stored challenges', async () => {
  const { env, beginSignup, db, send } = testInstance()
  const setupToken = env.TSUMIKI_SETUP_TOKEN!
  const options = await beginSignup('admin@example.org', { setupToken })
  expect(options.status).toBe(200)
  expect(JSON.stringify(db.select().from(verification).all())).not.toContain(setupToken)
  expect(db.select().from(user).all()).toHaveLength(0)
  const { challenge, authenticatorSelection } = await options.json()
  expect(authenticatorSelection.userVerification).toBe('required')
  const response = registrationResponse(challenge)
  const finish = (registration: object) =>
    send(
      'passkey/verify-registration',
      {
        createSession: true,
        response: { ...response, registration },
      },
      cookies(options),
    )
  expect((await finish({})).status).toBe(403)
  expect((await finish({ setupToken })).ok).toBe(false)
  expect(db.select().from(user).all()).toHaveLength(0)
})
test('OIDC-only registration checks the server-side callback method', () => {
  const { db, env } = testInstance()
  const policy = { ...env, TSUMIKI_REGISTRATION: 'oidc-only' as const }
  expect(() =>
    authorizeRegistration(db, policy, 'a@example.org', false, { provider: 'oidc' }),
  ).toThrow()
  expect(authorizeRegistration(db, policy, 'a@example.org', true, {}).data.instanceAdmin).toBe(true)
})
test('without an IdP the social endpoint cannot start OIDC sign-in', async () => {
  const { send } = testInstance()
  const result = await send('sign-in/social', { provider: 'oidc', callbackURL: '/' })
  expect(result.ok).toBe(false)
})

test('configured OIDC starts discovery with a verified callback and blocks passkey registration', async ({
  onTestFinished,
}) => {
  const issuer = 'https://id.example.org'
  const discovery = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      issuer,
      authorization_endpoint: issuer + '/authorize',
      token_endpoint: issuer + '/token',
      userinfo_endpoint: issuer + '/userinfo',
      jwks_uri: issuer + '/jwks',
      id_token_signing_alg_values_supported: ['RS256'],
    }),
  )
  onTestFinished(() => discovery.mockRestore())
  const { send, signup, auth } = testInstance({
    TSUMIKI_REGISTRATION: 'oidc-only',
    TSUMIKI_OIDC_ISSUER: issuer,
    TSUMIKI_OIDC_CLIENT_ID: 'tsumiki',
    TSUMIKI_OIDC_CLIENT_SECRET: 'test-client-secret',
  })
  expect((await signup('alice@example.org')).status).toBe(403)
  const result = await send('sign-in/social', {
    provider: 'oidc',
    callbackURL: '/',
    disableRedirect: true,
  })
  expect(result.status).toBe(200)
  const url = new URL((await result.json()).url)
  expect(url.origin).toBe(issuer)
  expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/auth/callback/oidc')
  expect(url.searchParams.get('nonce')).toBeTruthy()
  expect(url.searchParams.get('code_challenge')).toBeTruthy()

  // Complete the authorization code exchange against a disposable test identity provider.
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const claims = encode({
    sub: 'alice',
    email: 'alice@example.org',
    email_verified: true,
    name: 'Alice',
    iss: issuer,
    aud: 'tsumiki',
    iat: now,
    exp: now + 120,
    nonce: url.searchParams.get('nonce'),
  })
  const payload = encode({ alg: 'RS256', kid: 'test-key' }) + '.' + claims
  const token =
    payload + '.' + sign('sha256', Buffer.from(payload), privateKey).toString('base64url')
  discovery.mockImplementation(async (request) => {
    const target = new URL(request instanceof Request ? request.url : request)
    if (target.pathname === '/token')
      return Response.json({ access_token: 'test', token_type: 'Bearer', id_token: token })
    if (target.pathname === '/jwks')
      return Response.json({
        keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256' }],
      })
    throw new Error('Unexpected identity provider endpoint')
  })
  const callback = new URL(url.searchParams.get('redirect_uri')!)
  callback.searchParams.set('state', url.searchParams.get('state')!)
  callback.searchParams.set('code', 'test-code')
  const response = await handleAuth(new Request(callback, { headers: cookies(result) }), auth)
  expect(response.headers.get('location')).toBe('/')
  const session = await auth.api.getSession({ headers: cookies(response) })
  expect(session?.user.email).toBe('alice@example.org')
  expect(session?.user.instanceAdmin).toBe(true)
})

test('two pending registrations for one address cannot add a second passkey', async () => {
  const { db, beginSignup, signup, send } = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const email = 'alex@example.org'
  const pending = await beginSignup(email)
  const { challenge } = await pending.json()
  expect((await signup(email)).ok).toBe(true)
  const duplicate = await send(
    'passkey/verify-registration',
    {
      createSession: true,
      response: registrationResponse(challenge),
    },
    cookies(pending),
  )
  expect(duplicate.status).toBe(403)
  expect(db.select().from(passkey).all()).toHaveLength(1)
})
