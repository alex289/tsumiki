import { z } from 'zod'
import { id } from './project'
import { notificationSettings } from './notifications'
import { notificationPreferences } from '../server/domain/preferences'
import { createServerFn } from '@tanstack/react-start'
import { context } from '../server/context'
import { destinations } from '../server/domain/destinations'
import { WorkspaceError } from '../server/domain/workspaces'
import { destinationCommand } from './notifications'
export const manageDestinations = createServerFn({ method: 'POST' })
  .validator(destinationCommand)
  .handler(async ({ data }) => {
    try {
      return { entries: await destinations(context(), data) }
    } catch (error) {
      return {
        error: error instanceof WorkspaceError ? error.message : 'Could not update destinations.',
      }
    }
  })

export const preferences = createServerFn({ method: 'POST' })
  .validator(z.strictObject({ workspaceId: id, settings: notificationSettings.optional() }))
  .handler(({ data }) => notificationPreferences(context(), data.workspaceId, data.settings))
