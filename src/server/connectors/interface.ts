import { z } from 'zod'
import { externalLabel, stateName, type Mapping } from '../../lib/connectors'
import { categories } from '../../lib/project'

// A source status with a known category. It takes precedence over the mapping of the plain state.
const sourceStatus = z.object({ name: z.string(), category: z.enum(categories) })
type SourceStatus = z.infer<typeof sourceStatus>
export const externalItem = z.object({
  externalId: z.string().min(1),
  number: z.number().int().positive(),
  url: z.url({ protocol: /^https$/ }),
  title: z.string().trim().min(1),
  body: z.string(),
  state: stateName,
  status: sourceStatus.optional(),
  labels: z.array(externalLabel),
  assignees: z
    .array(
      z.object({
        name: z.string().min(1),
        identity: z.string().min(1),
        email: z.email().optional(),
      }),
    )
    .default([]),
  dueAt: z.iso.datetime({ offset: true }).nullable().default(null),
  // Only loaded because it was imported before. Someone else is assigned by now.
  handedOver: z.boolean().default(false),
})
export type ExternalItem = z.infer<typeof externalItem>
export type Remote = { name: string; id: string }
export type Connector = {
  // Resolve a user-supplied path to the stable upstream repository or project identity.
  connect: (name: string, token: string, signal: AbortSignal) => Promise<Remote>
  // A successful result represents a complete snapshot. A failed page must reject the entire fetch.
  // With `mine`, it covers the items assigned to the owner of the token and the known ones,
  // so imported issues keep following the source after someone else takes over.
  fetch: (
    remote: Remote,
    token: string,
    signal: AbortSignal,
    mine?: { known: string[] },
  ) => Promise<ExternalItem[]>
}
export class SyncError extends Error {}
// "In review" and "Review" name the same column.
const columnName = (name: string) => name.trim().toLowerCase().replace(/^in /, '')
export function mappedStatus(
  states: Mapping,
  state: string,
  statuses: ReadonlyArray<{ id: string; name: string; category: string; position: number }>,
  source?: SourceStatus,
) {
  if (!source && !Object.hasOwn(states, state))
    throw new SyncError('Map all source states before syncing.')
  const category = source?.category ?? states[state]
  const columns = statuses
    .filter((s) => s.category === category)
    .sort((a, b) => a.position - b.position)
  const status =
    (source && columns.find((s) => columnName(s.name) === columnName(source.name))) ?? columns[0]
  if (!status) throw new SyncError('No matching status in the target project.')
  return status.id
}
