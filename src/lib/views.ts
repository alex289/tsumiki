import { z } from 'zod'
import { id, priorities } from './project'
export const snoozeFilters = ['', 'all', 'only'] as const
export type SnoozeFilter = (typeof snoozeFilters)[number]
export const filters = z.strictObject({
  status: z.string().max(128),
  label: z.string().max(128),
  priority: z.enum(['', ...priorities]),
  assignee: z.string().max(128),
  snoozed: z.enum(snoozeFilters).optional(),
})
export type Filters = z.infer<typeof filters>
const scope = { workspaceId: id, projectId: id }
export const viewCommand = z.discriminatedUnion('action', [
  z.strictObject({
    ...scope,
    action: z.literal('save'),
    id: id.optional(),
    name: z.string().trim().min(1).max(96),
    mode: z.enum(['board', 'list']),
    shared: z.boolean(),
    filters,
  }),
  z.strictObject({ ...scope, action: z.literal('delete'), id }),
])
export type ViewCommand = z.infer<typeof viewCommand>
