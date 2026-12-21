import { getRequestHeaders, setResponseHeader } from '@tanstack/react-start/server'
import { getAuth } from './auth'
import { getDatabase } from './db/client'
import { readEnv } from './env'
export function context() {
  setResponseHeader('Cache-Control', 'private, no-store')
  return { auth: getAuth(), db: getDatabase(), headers: getRequestHeaders(), env: readEnv() }
}
