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
