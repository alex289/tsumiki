import { z } from 'zod'
import { externalLabel, stateName, type Mapping } from '../../lib/connectors'

export const externalItem = z.object({
  externalId: z.string().min(1),
  number: z.number().int().positive(),
  url: z.url({ protocol: /^https$/ }),
  title: z.string().trim().min(1),
  body: z.string(),
  state: stateName,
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
})
export type ExternalItem = z.infer<typeof externalItem>
export type Remote = { name: string; id: string }
export type Connector = {
  // Resolve a user-supplied path to the stable upstream repository or project identity.
  connect: (name: string, token: string, signal: AbortSignal) => Promise<Remote>
  // A successful result represents a complete snapshot. A failed page must reject the entire fetch.
  fetch: (remote: Remote, token: string, signal: AbortSignal) => Promise<ExternalItem[]>
}
export class SyncError extends Error {}
export function mappedStatus(
  states: Mapping,
  state: string,
  statuses: ReadonlyArray<{ id: string; category: string; position: number }>,
) {
  if (!Object.hasOwn(states, state)) throw new SyncError('Map all source states before syncing.')
  const status = statuses
    .filter((s) => s.category === states[state])
    .sort((a, b) => a.position - b.position)[0]
  if (!status) throw new SyncError('No matching status in the target project.')
  return status.id
}
