import { z } from 'zod'
import { categories, color } from './project.ts'

export const providers = ['github', 'azure'] as const
export type Provider = (typeof providers)[number]
export const providerNames = { github: 'GitHub', azure: 'Azure DevOps' }
export const processes = ['Agile', 'Scrum', 'CMMI', 'Basic'] as const
export type Process = (typeof processes)[number]
export const stateName = z.string().trim().min(1).max(128)
export const mapping = z.record(stateName, z.enum(categories))
export type Mapping = z.infer<typeof mapping>
export const externalLabel = z.object({ name: z.string().min(1), color })
export type ExternalLabel = z.infer<typeof externalLabel>

export const githubMapping = { open: 'Todo', closed: 'Done' } satisfies Mapping
const credential = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .regex(/^[!-~]+$/)
const identityMapping = z.strictObject({
  identity: z.string().trim().min(1).max(512),
  userId: z.string().min(1).max(128),
})
export type IdentityMapping = z.infer<typeof identityMapping>
const settings = {
  assignedToMe: z.boolean().optional(),
  identities: z.array(identityMapping).optional(),
  intervalMinutes: z.int().min(1).max(1440),
  mapping,
  webhook: z.boolean(),
}
const scope = { workspaceId: z.string().min(1).max(128) }
const existing = { ...scope, id: z.uuid() }
export const connectorCommand = z.discriminatedUnion('action', [
  z.strictObject({ ...scope, action: z.literal('list') }),
  z.strictObject({
    ...scope,
    action: z.literal('connect'),
    projectId: z.string().min(1).max(128),
    provider: z.enum(providers),
    remote: z.string().trim().min(1).max(256),
    process: z.enum(processes).optional(),
    token: credential,
    ...settings,
  }),
  z.strictObject({
    ...existing,
    action: z.literal('edit'),
    token: credential.optional(),
    process: z.enum(processes).optional(),
    ...settings,
  }),
  z.strictObject({ ...existing, action: z.literal('sync') }),
  z.strictObject({ ...existing, action: z.literal('disconnect') }),
])
export type ConnectorCommand = z.infer<typeof connectorCommand>

const activeStates = {
  Active: 'In Progress',
  Resolved: 'In Progress',
  Closed: 'Done',
  Removed: 'Cancelled',
} satisfies Mapping
export const azureMappings = {
  Agile: { New: 'Todo', ...activeStates },
  Scrum: {
    New: 'Todo',
    Approved: 'Todo',
    'To Do': 'Todo',
    Committed: 'In Progress',
    'In Progress': 'In Progress',
    Done: 'Done',
    Removed: 'Cancelled',
  },
  CMMI: { Proposed: 'Todo', New: 'Todo', ...activeStates },
  Basic: { 'To Do': 'Todo', Doing: 'In Progress', Done: 'Done' },
} satisfies Record<Process, Mapping>
