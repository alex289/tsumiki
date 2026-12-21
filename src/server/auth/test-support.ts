import { encodeCBOR, type CBORType } from '@levischuck/tiny-cbor'
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from 'vitest'
import { openDatabase } from '../db/client'
import { readEnv } from '../env'
import { createAuth, handleAuth } from './index'

export function testInstance(settings: NodeJS.ProcessEnv = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tsumiki-auth-'))
  const db = openDatabase(dir)
  onTestFinished(() => {
    db.$client.close()
    rmSync(dir, { force: true, recursive: true })
  })
  const env = readEnv({
    TSUMIKI_SECRET: randomBytes(32).toString('hex'),
    TSUMIKI_SETUP_TOKEN: randomBytes(32).toString('hex'),
    ...settings,
  })
  const auth = createAuth(db, env)
  async function send(path: string, body: object, headers?: Headers) {
    return handleAuth(
      new Request(env.TSUMIKI_URL + '/api/auth/' + path, {
        method: 'POST',
        headers: {
          origin: env.TSUMIKI_URL,
          'content-type': 'application/json',
          cookie: headers?.get('cookie') ?? '',
        },
        body: JSON.stringify(body),
      }),
      auth,
    )
  }
  async function beginSignup(email: string, extra: object = {}) {
    return send('passkey/generate-register-options', { email, name: email.split('@')[0], ...extra })
  }
  async function signup(email: string, extra: object = {}) {
    const options = await beginSignup(email, extra)
    if (!options.ok) return options
    const { challenge } = await options.json()
    return send(
      'passkey/verify-registration',
      {
        createSession: true,
        response: registrationResponse(challenge, extra),
      },
      cookies(options),
    )
  }
  return { db, env, auth, send, signup, beginSignup }
}

export function cookies(response: Response) {
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ')
  return new Headers({ cookie })
}

// A WebAuthn "none" attestation for a disposable ES256 credential on localhost.
export function registrationResponse(challenge: string, registration: object = {}) {
  const credential = randomBytes(32)
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const { x, y } = publicKey.export({ format: 'jwk' })
  const cose = encodeCBOR(
    new Map<number, CBORType>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(x!, 'base64url')],
      [-3, Buffer.from(y!, 'base64url')],
    ]),
  )
  const authData = Buffer.concat([
    createHash('sha256').update('localhost').digest(),
    Buffer.from([0x45]), // user present, verified, attested credential data
    Buffer.alloc(4 + 16), // counter and AAGUID
    Buffer.from([0, credential.length]),
    credential,
    cose,
  ])
  const attestation = encodeCBOR(
    new Map<string, CBORType>([
      ['fmt', 'none'],
      ['attStmt', new Map()],
      ['authData', authData],
    ]),
  )
  const id = credential.toString('base64url')
  return {
    id,
    rawId: id,
    type: 'public-key',
    registration,
    response: {
      clientDataJSON: Buffer.from(
        JSON.stringify({ type: 'webauthn.create', challenge, origin: 'http://localhost:3000' }),
      ).toString('base64url'),
      attestationObject: Buffer.from(attestation).toString('base64url'),
      transports: ['internal'],
    },
  }
}
