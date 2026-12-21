import { createServerFn } from '@tanstack/react-start'
import { context } from '../server/context'
import { accountView, workspaceAction, WorkspaceError } from '../server/domain/workspaces'
import { actionSchema } from './workspace'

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
