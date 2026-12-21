import { z } from 'zod'
export const id = z.string().min(1).max(128)
export const projectQuery = z.object({ workspaceId: id, projectId: id.optional() })
export const projectSearch = z.object({ project: id.optional().catch(undefined) })
export const projectCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('project'),
    name: z.string().trim().min(1).max(100),
    key: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z][A-Z0-9]*$/),
    effortMode: z.enum(['points', 'sizes']),
  }),
])
export const projectRequest = z.strictObject({ workspaceId: id, command: projectCommand })
export type Command = z.infer<typeof projectCommand>
export type ProjectQuery = z.infer<typeof projectQuery>
