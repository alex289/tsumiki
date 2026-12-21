import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders, setResponseHeader } from '@tanstack/react-start/server'
import { getAuth } from '../server/auth'
import { getDatabase } from '../server/db/client'
import { accountView, workspaceAction, WorkspaceError } from '../server/domain/workspaces'
import { readEnv } from '../server/env'
import { actionSchema } from './workspace'

function context() {
  setResponseHeader('Cache-Control', 'private, no-store')
  return { auth: getAuth(), db: getDatabase(), headers: getRequestHeaders(), env: readEnv() }
}

export const loadAccount = createServerFn({ method: 'GET' }).handler(() => accountView(context()))

export const updateAccount = createServerFn({ method: 'POST' })
  .validator(actionSchema)
  .handler(async ({ data }): Promise<{ link?: string; error?: string }> => {
    try {
      return await workspaceAction(context(), data)
    } catch (error) {
      return {
        error:
          error instanceof WorkspaceError
            ? error.message
            : 'Unable to complete that action. Check your permissions and try again.',
      }
    }
  })
