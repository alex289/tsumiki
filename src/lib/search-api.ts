import { z } from 'zod'
import { createServerFn } from '@tanstack/react-start'
import { id } from './project'
import { context } from '../server/context'
import { searchWorkspace } from '../server/domain/search'

export const searchContent = createServerFn({ method: 'POST' })
  .validator(z.strictObject({ workspaceId: id, query: z.string().trim().min(1).max(512) }))
  .handler(({ data }) => searchWorkspace(context(), data.workspaceId, data.query))
