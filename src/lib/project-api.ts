import { inboxAction } from '../server/domain/inbox'
import { inboxRequest } from './project'
import { createServerFn } from '@tanstack/react-start'
import { context } from '../server/context'
import { projectAction, projectView } from '../server/domain/projects'
import { WorkspaceError } from '../server/domain/workspaces'
import { projectQuery, projectRequest } from './project'

export const getProject = createServerFn({ method: 'GET' })
  .validator(projectQuery)
  .handler(({ data }) => projectView(context(), data))
export const changeProject = createServerFn({ method: 'POST' })
  .validator(projectRequest)
  .handler(async ({ data }): Promise<{ id: string } | { error: string }> => {
    try {
      return { id: await projectAction(context(), data.workspaceId, data.command) }
    } catch (error) {
      if (error instanceof WorkspaceError) return { error: error.message }
      throw error
    }
  })

export const changeInbox = createServerFn({ method: 'POST' })
  .validator(inboxRequest)
  .handler(async ({ data }) => {
    await inboxAction(context(), data.workspaceId, data.command)
  })
