import { z } from 'zod'
import { id } from './project.ts'

export const statsRanges = ['14d', '30d', '90d'] as const
export type StatsRange = (typeof statsRanges)[number]

export const statsQuery = z.strictObject({
  workspaceId: id,
  projectId: id.optional(),
  range: z.enum(statsRanges).default('30d'),
})
export type StatsQuery = z.infer<typeof statsQuery>
