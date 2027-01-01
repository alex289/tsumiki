import { z } from 'zod'
import { id } from './project'
// A project limit only works with a single workspace, which the server checks.
export const grantAccess = {
  workspaceIds: z.array(id).min(1).max(256),
  projectId: id.optional(),
}
export const grantCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), workspaceId: id }),
  z.object({
    action: z.literal('create'),
    workspaceId: id,
    name: z.string().trim().min(1).max(32),
    ...grantAccess,
    workspaceIds: grantAccess.workspaceIds.optional(),
    scopes: z
      .array(z.enum(['read', 'write']))
      .min(1)
      .max(2),
  }),
  z.object({ action: z.literal('access'), workspaceId: id, id, ...grantAccess }),
  z.object({ action: z.literal('revoke'), workspaceId: id, id }),
])
export type GrantCommand = z.infer<typeof grantCommand>
