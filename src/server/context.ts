import {
  appendResponseHeader,
  getRequestHeaders,
  setResponseHeader,
} from '@tanstack/react-start/server'
import { getAuth } from './auth'
import { getDatabase } from './db/client'
import { readEnv } from './env'
export function context() {
  setResponseHeader('Cache-Control', 'private, no-store')
  return { auth: getAuth(), db: getDatabase(), headers: getRequestHeaders(), env: readEnv() }
}

// Extending a session also issues a new cookie. Every other lookup leaves the session untouched,
// so the browser's cookie cannot expire ahead of the session in the database.
export async function refreshSession({ auth, headers }: ReturnType<typeof context>) {
  const result = await auth.api.getSession({ headers, returnHeaders: true })
  for (const cookie of result.headers.getSetCookie()) appendResponseHeader('Set-Cookie', cookie)
}
