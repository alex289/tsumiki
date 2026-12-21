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
      projectId: id.optional(),
    }),
  )
  .handler(({ data }) => consent(context(), data))
