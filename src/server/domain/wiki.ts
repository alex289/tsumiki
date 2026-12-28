import { randomUUID } from 'node:crypto'
import { wikiSpans, replaceWiki } from '../../lib/wiki'
import { titleKey } from '../../lib/docs'
import type { Tx } from './issues'
import type { Origin } from './activity'
import { and, eq, isNotNull, like, notExists, or, sql } from 'drizzle-orm'
import {
  externalReference,
  doc,
  issue,
  status,
  comment,
  wikiLink,
  activity,
  organization,
} from '../db/schema'
import type { Database } from '../auth/registration'
import { access, type Context, type ProjectAccess } from './workspaces'
import type { WikiTarget } from '../../lib/wiki'

// For forms on pages that do not load the targets along with their content.
export async function linkTargets(ctx: Context, workspaceId: string, projectId: string) {
  return wikiTargets(ctx.db, await access(ctx, workspaceId), projectId)
}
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

type Source = (typeof wikiLink.$inferSelect)['sourceKind']
export function indexLinks(
  tx: Tx,
  workspaceId: string,
  projectId: string,
  sourceKind: Source,
  sourceId: string,
  body: string,
) {
  const where = and(
    eq(wikiLink.workspaceId, workspaceId),
    eq(wikiLink.projectId, projectId),
    eq(wikiLink.sourceKind, sourceKind),
    eq(wikiLink.sourceId, sourceId),
  )
  tx.delete(wikiLink).where(where).run()
  const keys = new Set(wikiSpans(body).map((s) => s.key))
  for (const targetKey of keys)
    tx.insert(wikiLink).values({ workspaceId, projectId, sourceKind, sourceId, targetKey }).run()
}

// Upgrade Markdown written before the link index was introduced. Only inspect
// possible sources without an index, independently for each workspace.
export function backfillLinks(db: Database) {
  for (const { id: workspaceId } of db.select({ id: organization.id }).from(organization).all()) {
    db.transaction((tx) => {
      for (const source of ['issue', 'comment', 'doc'] as const) {
        const table = source === 'doc' ? doc : source === 'comment' ? comment : issue
        const missing = and(
          eq(table.workspaceId, workspaceId),
          like(table.body, '%[[%'),
          notExists(
            tx
              .select({ id: wikiLink.sourceId })
              .from(wikiLink)
              .where(
                and(
                  eq(wikiLink.workspaceId, workspaceId),
                  eq(wikiLink.sourceKind, source),
                  eq(wikiLink.sourceId, table.id),
                ),
              ),
          ),
        )
        const rows =
          source === 'comment'
            ? tx
                .select({ id: comment.id, body: comment.body, projectId: issue.projectId })
                .from(comment)
                .innerJoin(
                  issue,
                  and(eq(issue.id, comment.issueId), eq(issue.workspaceId, workspaceId)),
                )
                .where(missing)
                .all()
            : source === 'doc'
              ? tx
                  .select({ id: doc.id, body: doc.body, projectId: doc.projectId })
                  .from(doc)
                  .where(missing)
                  .all()
              : tx
                  .select({ id: issue.id, body: issue.body, projectId: issue.projectId })
                  .from(issue)
                  .where(missing)
                  .all()
        for (const row of rows)
          if (row.projectId) indexLinks(tx, workspaceId, row.projectId, source, row.id, row.body)
      }
    })
  }
}

function sources(db: Database | Tx, workspaceId: string, target: string, projectId?: string) {
  return db
    .select({
      sourceId: wikiLink.sourceId,
      kind: wikiLink.sourceKind,
      projectId: wikiLink.projectId,
      docTitle: doc.title,
      issueTitle: issue.title,
      issueId: issue.id,
      key: issue.key,
      status: status.name,
    })
    .from(wikiLink)
    .leftJoin(
      doc,
      and(
        eq(wikiLink.sourceKind, 'doc'),
        eq(doc.workspaceId, workspaceId),
        eq(doc.projectId, wikiLink.projectId),
        eq(doc.id, wikiLink.sourceId),
      ),
    )
    .leftJoin(
      comment,
      and(
        eq(wikiLink.sourceKind, 'comment'),
        eq(comment.workspaceId, workspaceId),
        eq(comment.id, wikiLink.sourceId),
      ),
    )
    .leftJoin(
      issue,
      and(
        eq(issue.workspaceId, workspaceId),
        eq(issue.projectId, wikiLink.projectId),
        or(
          and(eq(wikiLink.sourceKind, 'issue'), eq(issue.id, wikiLink.sourceId)),
          eq(issue.id, comment.issueId),
        ),
      ),
    )
    .leftJoin(status, and(eq(status.workspaceId, workspaceId), eq(status.id, issue.statusId)))
    .where(
      and(
        eq(wikiLink.workspaceId, workspaceId),
        eq(wikiLink.targetKey, titleKey(target)),
        projectId ? eq(wikiLink.projectId, projectId) : undefined,
      ),
    )
    .all()
}
function isIssueKey(db: Database | Tx, workspaceId: string, title: string) {
  return !!db
    .select({ id: issue.id })
    .from(issue)
    .where(and(eq(issue.workspaceId, workspaceId), eq(issue.key, title.toUpperCase())))
    .get()
}
export function backlinks(
  db: Database,
  { workspaceId }: ProjectAccess,
  target: string,
  projectId?: string,
) {
  if (projectId && isIssueKey(db, workspaceId, target)) return []
  return sources(db, workspaceId, target, projectId).map((row) => ({
    ...row,
    title: row.docTitle ?? row.issueTitle,
  }))
}

export function renameLinks(
  tx: Tx,
  { workspaceId, actor }: ProjectAccess,
  previous: typeof doc.$inferSelect,
  title: string,
  origin: Origin,
  now: Date,
) {
  const { projectId, titleKey: old } = previous
  if (isIssueKey(tx, workspaceId, previous.title)) return
  for (const ref of sources(tx, workspaceId, old, projectId)) {
    if (
      ref.kind === 'issue' &&
      tx
        .select({ id: externalReference.issueId })
        .from(externalReference)
        .where(
          and(
            eq(externalReference.workspaceId, workspaceId),
            eq(externalReference.issueId, ref.sourceId),
          ),
        )
        .get()
    )
      continue
    const table = ref.kind === 'doc' ? doc : ref.kind === 'issue' ? issue : comment
    const scope = and(eq(table.workspaceId, workspaceId), eq(table.id, ref.sourceId))
    const row = tx.select({ body: table.body }).from(table).where(scope).get()
    if (!row) continue
    const body = replaceWiki(row.body, (key) => (key === old ? '[[' + title + ']]' : undefined))
    if (body === row.body) continue
    if (ref.kind === 'doc') {
      // The renamed doc itself already receives its new revision in docAction.
      tx.update(doc)
        .set({
          body,
          updatedAt: now,
          updatedBy: actor,
          revision: ref.sourceId === previous.id ? undefined : sql`${doc.revision}+1`,
        })
        .where(scope)
        .run()
    } else if (ref.kind === 'comment') tx.update(comment).set({ body }).where(scope).run()
    else tx.update(issue).set({ body, updatedAt: now }).where(scope).run()
    indexLinks(tx, workspaceId, projectId, ref.kind, ref.sourceId, body)
    tx.insert(activity)
      .values({
        workspaceId,
        actorId: actor,
        id: randomUUID(),
        issueId: ref.issueId,
        entityId: ref.sourceId,
        action: 'rename_wikilink',
        createdAt: now,
        before: { title: previous.title },
        after: { title },
        ...origin,
      })
      .run()
  }
}
