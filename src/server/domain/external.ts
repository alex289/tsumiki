import { and, eq, isNotNull } from 'drizzle-orm'
import { connector, externalReference, issue } from '../db/schema'
import type { Database } from '../auth/registration'
import type { ProjectAccess } from './workspaces'
import type { Tx } from './issues'

// Keep source labels distinct from editable local labels, even if the names match.
// The projection is shared by the board, issue details and MCP responses.
export function references(db: Database | Tx, { workspaceId }: ProjectAccess, projectId: string) {
  const rows = db
    .select({
      issueId: externalReference.issueId,
      provider: connector.provider,
      remote: connector.remote,
      externalId: externalReference.externalId,
      number: externalReference.number,
      url: externalReference.url,
      state: externalReference.state,
      labels: externalReference.labels,
      assignees: externalReference.assignees,
      sourceDueAt: externalReference.sourceDueAt,
      lastSyncAt: externalReference.lastSyncAt,
      missing: externalReference.missing,
      connected: isNotNull(connector.token).mapWith(Boolean),
    })
    .from(externalReference)
    .innerJoin(
      connector,
      and(
        eq(connector.id, externalReference.connectorId),
        eq(connector.workspaceId, workspaceId),
        eq(connector.projectId, projectId),
      ),
    )
    .innerJoin(
      issue,
      and(
        eq(issue.id, externalReference.issueId),
        eq(issue.workspaceId, workspaceId),
        eq(issue.projectId, projectId),
      ),
    )
    .where(eq(externalReference.workspaceId, workspaceId))
    .all()
  return new Map(rows.map(({ issueId, ...reference }) => [issueId, reference]))
}
