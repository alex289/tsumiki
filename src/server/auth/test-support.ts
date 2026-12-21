import { randomBytes } from 'node:crypto'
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
  const signup = (email: string, extra: object = {}) =>
    send('sign-up/email', {
      email,
      password: 'password-for-test',
      name: email.split('@')[0],
      ...extra,
    })
  return { db, env, auth, send, signup }
}

export function cookies(response: Response) {
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ')
  return new Headers({ cookie })
}
