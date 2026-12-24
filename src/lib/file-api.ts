import { createServerFn } from '@tanstack/react-start'
import { context } from '../server/context'
import { changeIcon } from '../server/domain/files'
import { WorkspaceError } from '../server/domain/workspaces'
import { iconRequest } from './files'

export const saveIcon = createServerFn({ method: 'POST' })
  .validator((data: FormData) => iconRequest.parse(Object.fromEntries(data)))
  .handler(async ({ data }): Promise<{ error?: string }> => {
    try {
      await changeIcon(context(), data)
      return {}
    } catch (error) {
      // Database errors include the statement and its values.
      return { error: error instanceof WorkspaceError ? error.message : 'Could not save the icon.' }
    }
  })
