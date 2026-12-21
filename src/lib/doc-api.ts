import { createServerFn } from '@tanstack/react-start'
import { context } from '../server/context'
import { WorkspaceError } from '../server/domain/workspaces'
import { docAction } from '../server/domain/docs'
import { docRequest } from './docs'
export const changeDoc = createServerFn({ method: 'POST' })
  .validator(docRequest)
  .handler(async ({ data }) => {
    try {
      return await docAction(context(), data)
    } catch (error) {
      if (error instanceof WorkspaceError) return { error: error.message }
      throw error
    }
  })
