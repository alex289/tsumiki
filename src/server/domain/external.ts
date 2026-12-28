import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { comment, connector, externalReference, issue, wikiLink } from '../db/schema'
import type { Database } from '../auth/registration'
import { type ProjectAccess, WorkspaceError } from './workspaces'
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

// Deletes an imported issue and keeps its external ID, because the source still has the item.
export function deleteImported(
  tx: Tx,
  { workspaceId, canManage }: ProjectAccess,
  { projectId, issueId }: { projectId: string; issueId: string },
) {
  if (!canManage) throw new WorkspaceError('Only owners and admins can delete imported issues.')
  const row = tx
    .select({
      connectorId: connector.id,
      ignored: connector.ignored,
      externalId: externalReference.externalId,
    })
    .from(issue)
    .innerJoin(
      externalReference,
      and(eq(externalReference.workspaceId, workspaceId), eq(externalReference.issueId, issue.id)),
    )
    .innerJoin(
      connector,
      and(eq(connector.workspaceId, workspaceId), eq(connector.id, externalReference.connectorId)),
    )
    .where(
      and(
        eq(issue.workspaceId, workspaceId),
        eq(issue.projectId, projectId),
        eq(issue.id, issueId),
      ),
    )
    .get()
  if (!row) throw new WorkspaceError('Imported issue not found.')
  tx.update(connector)
    .set({ ignored: [...new Set([...row.ignored, row.externalId])] })
    .where(and(eq(connector.workspaceId, workspaceId), eq(connector.id, row.connectorId)))
    .run()
  // Everything else that belongs to the issue is removed by foreign keys.
  const comments = tx
    .select({ id: comment.id })
    .from(comment)
    .where(and(eq(comment.workspaceId, workspaceId), eq(comment.issueId, issueId)))
  tx.delete(wikiLink)
    .where(
      and(
        eq(wikiLink.workspaceId, workspaceId),
        eq(wikiLink.sourceKind, 'comment'),
        inArray(wikiLink.sourceId, comments),
      ),
    )
    .run()
  tx.delete(wikiLink)
    .where(
      and(
        eq(wikiLink.workspaceId, workspaceId),
        eq(wikiLink.sourceKind, 'issue'),
        eq(wikiLink.sourceId, issueId),
      ),
    )
    .run()
  tx.delete(issue)
    .where(and(eq(issue.workspaceId, workspaceId), eq(issue.id, issueId)))
    .run()
  return issueId
}
