import { createServerFn } from '@tanstack/react-start'
import { connectorCommand } from './connectors'
import { context } from '../server/context'
import { connectors } from '../server/domain/connectors'
import { WorkspaceError } from '../server/domain/workspaces'

export const manageConnectors = createServerFn({ method: 'POST' })
  .validator(connectorCommand)
  .handler(async ({ data }) => {
    try {
      return await connectors(context(), data)
    } catch (error) {
      return {
        error: error instanceof WorkspaceError ? error.message : 'Could not update connectors.',
      }
    }
  })
