import { sql } from 'drizzle-orm'
import { access, type Context, type ProjectAccess } from './workspaces'

export type SearchHit = {
  kind: 'doc' | 'issue' | 'comment'
  id: string
  workspaceId: string
  title: string
  key: string | null
  projectId: string | null
  issueId: string | null
  snippet: string
}

export async function searchWorkspace(ctx: Context, workspaceId: string, query: string) {
  const grant = await access(ctx, workspaceId)
  return searchIndex(ctx.db, [grant], query)
}
export function searchIndex(
  db: Context['db'],
  grants: ProjectAccess[],
  query: string,
  projectId?: string,
) {
  // Search for literal word prefixes. Never treat a user's punctuation or
  // operators as part of the FTS query language.
  const terms = query.match(/[\p{L}\p{M}\p{N}]+/gu)
  if (!terms?.length) return []
  const match = terms.map((t) => '"' + t + '"*').join(' AND ')
  const scope = sql.join(
    grants.map((grant) => sql`${grant.workspaceId}`),
    sql`, `,
  )
  return db.all<SearchHit>(sql`
  SELECT f.kind, f.source_id AS id, f.workspace_id AS workspaceId, coalesce(d.title,i.title) AS title,
         i.key, coalesce(d.project_id,i.project_id) AS projectId,
         i.id AS issueId, snippet(search_fts,5,'','','…',14) AS snippet
  FROM search_fts f
  LEFT JOIN doc d ON f.kind='doc' AND d.workspace_id=f.workspace_id AND d.id=f.source_id
  LEFT JOIN comment c ON f.kind='comment' AND c.workspace_id=f.workspace_id AND c.id=f.source_id
  LEFT JOIN issue i ON i.workspace_id=f.workspace_id AND i.id=CASE f.kind WHEN 'issue' THEN f.source_id ELSE c.issue_id END
  WHERE search_fts MATCH ${match} AND f.workspace_id IN (${scope})
    AND (d.id IS NOT NULL OR i.id IS NOT NULL)
    ${projectId ? sql`AND coalesce(d.project_id,i.project_id)=${projectId}` : sql``}
  ORDER BY (i.key=${query.trim().toUpperCase()}) IS TRUE DESC, bm25(search_fts,0,0,0,10,5,1), f.source_id
  LIMIT 40
 `)
}
