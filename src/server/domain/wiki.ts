import { and, eq, isNotNull } from 'drizzle-orm'
import { doc, issue, status } from '../db/schema'
import type { Database } from '../auth/registration'
import type { ProjectAccess } from './workspaces'
import type { WikiTarget } from '../../lib/wiki'

export function wikiTargets(
  db: Database,
  { workspaceId }: ProjectAccess,
  projectId: string,
): WikiTarget[] {
  const docs = db
    .select({ id: doc.id, title: doc.title, projectId: doc.projectId })
    .from(doc)
    .where(and(eq(doc.workspaceId, workspaceId), eq(doc.projectId, projectId), eq(doc.kind, 'doc')))
    .orderBy(doc.titleKey)
    .all()
  const issues = db
    .select({
      id: issue.id,
      projectId: issue.projectId,
      title: issue.title,
      key: issue.key,
      status: status.name,
      color: status.color,
    })
    .from(issue)
    .innerJoin(
      status,
      and(
        eq(status.workspaceId, workspaceId),
        eq(status.id, issue.statusId),
        eq(status.projectId, issue.projectId),
      ),
    )
    .where(and(eq(issue.workspaceId, workspaceId), isNotNull(issue.key)))
    .orderBy(issue.key)
    .all()
  return [
    ...docs.map((d) => ({ ...d, kind: 'doc' as const })),
    ...issues.map((i) => ({ ...i, kind: 'issue' as const, key: i.key!, projectId: i.projectId! })),
  ]
}
