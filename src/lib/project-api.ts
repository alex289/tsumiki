import { inboxAction } from '../server/domain/inbox'
import { inboxRequest } from './project'
import { createServerFn } from '@tanstack/react-start'
import { context } from '../server/context'
import { projectAction, projectBatch, projectView } from '../server/domain/projects'
import { WorkspaceError } from '../server/domain/workspaces'
import { changePin } from '../server/domain/pins'
import { batchRequest, pinRequest, projectQuery, projectRequest } from './project'

export const getProject = createServerFn({ method: 'GET' })
  .validator(projectQuery)
  .handler(({ data }) => projectView(context(), data))
export const changeProject = createServerFn({ method: 'POST' })
  .validator(projectRequest)
  .handler(async ({ data }): Promise<{ id: string } | { error: string }> => {
    try {
      return { id: await projectAction(context(), data.workspaceId, data.command) }
    } catch (error) {
      // Database errors include the statement and its values.
      return {
        error: error instanceof WorkspaceError ? error.message : 'Could not save your changes.',
      }
    }
  })

export const changeItems = createServerFn({ method: 'POST' })
  .validator(batchRequest)
  .handler(async ({ data }): Promise<{ error?: string }> => {
    try {
      await projectBatch(context(), data.workspaceId, data.commands)
      return {}
    } catch (error) {
      return {
        error: error instanceof WorkspaceError ? error.message : 'Could not save your changes.',
      }
    }
  })

export const savePin = createServerFn({ method: 'POST' })
  .validator(pinRequest)
  .handler(async ({ data }): Promise<{ error?: string }> => {
    try {
      await changePin(context(), data.workspaceId, data.command)
      return {}
    } catch (error) {
      return {
        error: error instanceof WorkspaceError ? error.message : 'Could not change your pins.',
      }
    }
  })

export const changeInbox = createServerFn({ method: 'POST' })
  .validator(inboxRequest)
  .handler(async ({ data }) => {
    await inboxAction(context(), data.workspaceId, data.command)
  })

import { viewCommand } from './views'
import { changeView } from '../server/domain/views'
export const manageView = createServerFn({ method: 'POST' })
  .validator(viewCommand)
  .handler(async ({ data }) => {
    try {
      return { id: await changeView(context(), data) }
    } catch (error) {
      return {
        error: error instanceof WorkspaceError ? error.message : 'Could not save this view.',
      }
    }
  })
