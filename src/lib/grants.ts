import { grantAccess, grantCommand } from './credentials'
import { grants } from '../server/domain/grants'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { context } from '../server/context'
import { consent } from '../server/domain/grants'
import { id } from './project'
export const authorizeClient = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      workspaceId: id,
      query: z.string().min(1).max(16384),
      accept: z.boolean().optional(),
      ...grantAccess,
      workspaceIds: grantAccess.workspaceIds.optional(),
    }),
  )
  .handler(({ data }) => consent(context(), data))
export const manageGrants = createServerFn({ method: 'POST' })
  .validator(grantCommand)
  .handler(({ data }) => grants(context(), data))
