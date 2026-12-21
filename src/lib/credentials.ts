import { z } from 'zod'
import { id } from './project'
export const grantCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), workspaceId: id }),
  z.object({
    action: z.literal('create'),
    workspaceId: id,
    name: z.string().trim().min(1).max(32),
    projectId: id.optional(),
    scopes: z
      .array(z.enum(['read', 'write']))
      .min(1)
      .max(2),
  }),
  z.object({ action: z.literal('revoke'), workspaceId: id, id }),
])
export type GrantCommand = z.infer<typeof grantCommand>
