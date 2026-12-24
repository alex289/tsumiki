import { generateKeyPairSync, sign } from 'node:crypto'
import { handleAuth } from './index'
import { expect, onTestFinished, test, vi } from 'vitest'
import { account, member, organization, passkey, user, verification } from '../db/schema'
import { cookies, registrationResponse, testInstance } from './test-support'
import { authorizeRegistration, registrationPolicy } from './registration'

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
  const result = await send('sign-in/social', { provider: '0', callbackURL: '/' })
  expect(result.ok).toBe(false)
})

// Disposable identity providers, numbered in the given order. Each has the issuer https://<name>.example.org.
function identityProviders(...names: string[]) {
  const settings: NodeJS.ProcessEnv = {}
  for (const [index, name] of names.entries()) {
    const prefix = `TSUMIKI_OIDC_${index}_`
    settings[prefix + 'NAME'] = name
    settings[prefix + 'ISSUER'] = `https://${name}.example.org`
    settings[prefix + 'CLIENT_ID'] = 'tsumiki'
    settings[prefix + 'CLIENT_SECRET'] = 'test-client-secret'
  }
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  let token = ''
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (request) => {
    const { origin, pathname } = new URL(request instanceof Request ? request.url : request)
    if (pathname === '/.well-known/openid-configuration')
      return Response.json({
        issuer: origin,
        authorization_endpoint: origin + '/authorize',
        token_endpoint: origin + '/token',
        userinfo_endpoint: origin + '/userinfo',
        jwks_uri: origin + '/jwks',
        id_token_signing_alg_values_supported: ['RS256'],
      })
    if (pathname === '/token')
      return Response.json({ access_token: 'test', token_type: 'Bearer', id_token: token })
    if (pathname === '/jwks')
      return Response.json({
        keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256' }],
      })
    throw new Error('Unexpected identity provider endpoint')
  })
  onTestFinished(() => fetch.mockRestore())

  async function signIn(
    { send, auth }: ReturnType<typeof testInstance>,
    name: string,
    profile: object,
  ) {
    const start = await send('sign-in/social', {
      provider: String(names.indexOf(name)),
      callbackURL: '/',
      errorCallbackURL: '/',
      disableRedirect: true,
    })
    expect(start.status).toBe(200)
    const url = new URL((await start.json()).url)
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const now = Math.floor(Date.now() / 1000)
    const payload =
      encode({ alg: 'RS256', kid: 'test-key' }) +
      '.' +
      encode({
        email_verified: true,
        ...profile,
        iss: url.origin,
        aud: 'tsumiki',
        iat: now,
        exp: now + 120,
        nonce: url.searchParams.get('nonce'),
      })
    token = payload + '.' + sign('sha256', Buffer.from(payload), privateKey).toString('base64url')
    const callback = new URL(url.searchParams.get('redirect_uri')!)
    callback.searchParams.set('state', url.searchParams.get('state')!)
    callback.searchParams.set('code', 'test-code')
    const response = await handleAuth(new Request(callback, { headers: cookies(start) }), auth)
    const session = await auth.api.getSession({ headers: cookies(response) })
    return { url, response, location: response.headers.get('location'), user: session?.user }
  }
  return { settings, signIn }
}

test('configured OIDC starts discovery with a verified callback and blocks passkey registration', async () => {
  const { settings, signIn } = identityProviders('keycloak')
  const instance = testInstance({ ...settings, TSUMIKI_REGISTRATION: 'oidc-only' })
  expect((await instance.signup('alice@example.org')).status).toBe(403)
  const alice = { sub: 'alice', email: 'alice@example.org', name: 'Alice' }
  const { url, location, user } = await signIn(instance, 'keycloak', alice)
  expect(url.origin).toBe('https://keycloak.example.org')
  expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/auth/callback/0')
  expect(url.searchParams.get('nonce')).toBeTruthy()
  expect(url.searchParams.get('code_challenge')).toBeTruthy()
  expect(location).toBe('/')
  expect(user?.email).toBe('alice@example.org')
  expect(user?.instanceAdmin).toBe(true)
  // Nobody has a passkey, so the login screen leaves that method out.
  expect(registrationPolicy(instance.db, instance.env)).toMatchObject({
    fixed: true,
    passkeys: false,
    providers: [{ id: '0', name: 'keycloak' }],
  })
})

test('several OIDC providers work side by side without sharing accounts', async () => {
  const { settings, signIn } = identityProviders('keycloak', 'google')
  const instance = testInstance({ ...settings, TSUMIKI_REGISTRATION: 'oidc-only' })
  const alice = { sub: 'same', email: 'alice@example.org', name: 'Alice' }
  const first = await signIn(instance, 'keycloak', alice)
  // The same subject at another provider is a different person.
  const bob = { sub: 'same', email: 'bob@example.org', name: 'Bob' }
  const second = await signIn(instance, 'google', bob)
  expect(second.user?.email).toBe('bob@example.org')
  expect(second.user?.id).not.toBe(first.user?.id)
  // An address from another provider never opens an existing account.
  const takeover = await signIn(instance, 'google', { ...alice, sub: 'other' })
  expect(takeover.user).toBeUndefined()
  expect(takeover.location).toBe('/?error=account_not_linked')
  expect((await signIn(instance, 'keycloak', alice)).user?.id).toBe(first.user?.id)
  expect(instance.db.select().from(user).all()).toHaveLength(2)
})

test('an uninvited OIDC user returns to the login screen with a reason', async () => {
  const { settings, signIn } = identityProviders('keycloak')
  const instance = testInstance(settings)
  const setupToken = instance.env.TSUMIKI_SETUP_TOKEN
  expect((await instance.signup('admin@example.org', { setupToken })).ok).toBe(true)
  const eve = { sub: 'eve', email: 'eve@example.org', name: 'Eve' }
  const { user: account, location } = await signIn(instance, 'keycloak', eve)
  expect(account).toBeUndefined()
  expect(new URL(location!, 'http://localhost').searchParams.get('error')).toBe(
    'registration_not_allowed',
  )
})

test('each OIDC sign-in refreshes the profile image and nothing else', async () => {
  const { settings, signIn } = identityProviders('keycloak')
  const instance = testInstance({ ...settings, TSUMIKI_REGISTRATION: 'open' })
  const alice = { sub: 'alice', email: 'alice@example.org', name: 'Alice' }
  const picture = 'https://keycloak.example.org/alice.png'
  const created = await signIn(instance, 'keycloak', { ...alice, picture })
  expect(created.user?.image).toBe(picture)
  instance.db.update(user).set({ name: 'Ally' }).run()
  const changed = await signIn(instance, 'keycloak', {
    ...alice,
    email: 'other@example.org',
    picture: picture + '?v=2',
  })
  expect(changed.user).toMatchObject({
    id: created.user!.id,
    name: 'Ally',
    email: 'alice@example.org',
    image: picture + '?v=2',
  })
  for (const ignored of [undefined, 'javascript:alert(1)', 'data:image/svg+xml,<svg/>', 42]) {
    const { user: current } = await signIn(instance, 'keycloak', { ...alice, picture: ignored })
    expect(current).toMatchObject({ name: 'Ally', image: picture + '?v=2' })
  }
  const bob = { sub: 'bob', email: 'bob@example.org', name: 'Bob', picture: 'javascript:alert(1)' }
  expect((await signIn(instance, 'keycloak', bob)).user?.image).toBeFalsy()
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

test('the browser remembers the last successful sign-in method', async () => {
  const { settings, signIn } = identityProviders('keycloak', 'google')
  const instance = testInstance({ ...settings, TSUMIKI_REGISTRATION: 'open' })
  const lastUsed = (response: Response) =>
    response.headers.getSetCookie().find((value) => value.includes('last_used_login_method'))
  const registered = lastUsed(await instance.signup('bob@example.org'))
  expect(registered).toMatch(/^better-auth\.last_used_login_method=passkey;/)
  // The login screen reads the cookie in the browser.
  expect(registered).not.toMatch(/httponly/i)
  const alice = { sub: 'alice', email: 'alice@example.org', name: 'Alice' }
  const google = await signIn(instance, 'google', alice)
  expect(lastUsed(google.response)).toMatch(/^better-auth\.last_used_login_method=1;/)
  const refused = await signIn(instance, 'keycloak', alice)
  expect(refused.user).toBeUndefined()
  expect(lastUsed(refused.response)).toBeUndefined()
})
