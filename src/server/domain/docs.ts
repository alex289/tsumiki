import { notifyDoc } from './watchers'
import { indexLinks, renameLinks } from './wiki'
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { titleKey, type DocRequest } from '../../lib/docs'
import type { Database } from '../auth/registration'
import { doc, project, activity, user, wikiLink, issue } from '../db/schema'
import type { Origin } from './activity'
import { publishChange } from './events'
import { access, type Context, type ProjectAccess, WorkspaceError } from './workspaces'
import type { Tx } from './issues'

function tree(db: Database | Tx, workspaceId: string, projectId: string) {
  return db
    .select({
      id: doc.id,
      title: doc.title,
      kind: doc.kind,
      parentId: doc.parentId,
      revision: doc.revision,
    })
    .from(doc)
    .where(and(eq(doc.workspaceId, workspaceId), eq(doc.projectId, projectId)))
    .orderBy(doc.kind, doc.titleKey)
    .all()
}
export function docView(
  db: Database,
  { workspaceId }: ProjectAccess,
  projectId: string,
  id?: string,
) {
  const nodes = tree(db, workspaceId, projectId)
  const selected = id
    ? db
        .select({
          id: doc.id,
          title: doc.title,
          parentId: doc.parentId,
          body: doc.body,
          revision: doc.revision,
          updatedAt: doc.updatedAt,
          editor: user.name,
        })
        .from(doc)
        .innerJoin(user, eq(user.id, doc.updatedBy))
        .where(
          and(
            eq(doc.workspaceId, workspaceId),
            eq(doc.projectId, projectId),
            eq(doc.id, id),
            eq(doc.kind, 'doc'),
          ),
        )
        .get()
    : undefined
  // Issue keys take precedence over doc titles, just as in the Markdown preview.
  const docs = nodes.filter((n) => n.kind === 'doc')
  const sources = new Set(docs.map((n) => n.id))
  const byTitle = new Map(docs.map((n) => [titleKey(n.title), n.id]))
  const edges = db
    .select({ from: wikiLink.sourceId, key: wikiLink.targetKey })
    .from(wikiLink)
    .where(
      and(
        eq(wikiLink.workspaceId, workspaceId),
        eq(wikiLink.projectId, projectId),
        eq(wikiLink.sourceKind, 'doc'),
      ),
    )
    .all()
  if (edges.some((e) => /^[a-z][a-z0-9]*-\d+$/i.test(e.key))) {
    for (const row of db
      .select({ key: issue.key })
      .from(issue)
      .where(eq(issue.workspaceId, workspaceId))
      .all())
      if (row.key) byTitle.delete(titleKey(row.key))
  }
  return {
    nodes,
    selected,
    requestedId: id,
    edges: edges.flatMap(({ from, key }) => {
      const to = byTitle.get(key)
      return sources.has(from) && to ? [{ from, to }] : []
    }),
  }
}

export async function docAction(
  ctx: Context,
  { workspaceId, projectId, command }: DocRequest,
  origin: Origin = { source: 'ui' },
) {
  const grant = await access(ctx, workspaceId)
  return applyDocAction(ctx.db, grant, projectId, command, origin)
}
export function applyDocAction(
  db: Database,
  grant: ProjectAccess,
  projectId: string,
  command: DocRequest['command'],
  origin: Origin,
  initialBody = '',
) {
  const { workspaceId } = grant
  const result = db.transaction((tx) => {
    const projectScope = and(eq(project.workspaceId, workspaceId), eq(project.id, projectId))
    if (!tx.select({ id: project.id }).from(project).where(projectScope).get())
      throw new WorkspaceError('Project not found.')
    const scope = and(eq(doc.workspaceId, workspaceId), eq(doc.projectId, projectId))
    const id = command.action === 'create' ? randomUUID() : command.id
    const previous =
      command.action === 'create'
        ? undefined
        : tx
            .select()
            .from(doc)
            .where(and(scope, eq(doc.id, id)))
            .get()
    if (command.action !== 'create') {
      if (!previous) throw new WorkspaceError('Document or folder not found.')
      if (previous.revision !== command.revision)
        throw new WorkspaceError('This item has changed. Reopen it to get the latest version.')
    }
    const now = new Date()
    const revision = (previous?.revision ?? 0) + 1
    if (command.action === 'save') {
      if (!previous || previous.kind !== 'doc') throw new WorkspaceError('Document not found.')
      tx.update(doc)
        .set({ body: command.body, revision, updatedAt: now, updatedBy: grant.actor })
        .where(and(scope, eq(doc.id, id)))
        .run()
      indexLinks(tx, workspaceId, projectId, 'doc', id, command.body)
      notifyDoc(
        tx,
        workspaceId,
        projectId,
        id,
        previous.title,
        command.body,
        previous.body,
        grant.actor,
        origin,
        now,
      )
      tx.insert(activity)
        .values({
          id: randomUUID(),
          workspaceId,
          entityId: id,
          actorId: grant.actor,
          createdAt: now,
          action: 'save_doc',
          before: { revision: String(previous.revision) },
          after: { revision: String(revision) },
          ...origin,
        })
        .run()
      return { id, revision }
    }
    const kind = command.action === 'create' ? command.kind : previous!.kind
    const { title, parentId } = command
    const nodes = tree(tx, workspaceId, projectId)
    const folders = new Map(nodes.filter((n) => n.kind === 'folder').map((n) => [n.id, n]))
    for (let cursor = parentId; cursor;) {
      if (cursor === id) throw new WorkspaceError('A folder cannot contain itself.')
      const folder = folders.get(cursor)
      if (!folder) throw new WorkspaceError('Folder not found.')
      cursor = folder.parentId
    }
    const key = titleKey(title)
    if (
      nodes.some(
        (n) =>
          n.id !== id &&
          n.kind === kind &&
          titleKey(n.title) === key &&
          (kind === 'doc' || n.parentId === parentId),
      )
    )
      throw new WorkspaceError(
        kind === 'doc'
          ? 'Use a unique document title in this project.'
          : 'This folder already exists here.',
      )
    const values = {
      title,
      parentId,
      titleKey: key,
      revision,
      updatedAt: now,
      updatedBy: grant.actor,
    }
    if (previous)
      tx.update(doc)
        .set(values)
        .where(and(scope, eq(doc.id, id)))
        .run()
    else
      tx.insert(doc)
        .values({ ...values, id, kind, workspaceId, projectId, createdAt: now, body: initialBody })
        .run()
    if (!previous && kind === 'doc')
      notifyDoc(
        tx,
        workspaceId,
        projectId,
        id,
        title,
        initialBody,
        undefined,
        grant.actor,
        origin,
        now,
      )
    if (!previous && initialBody) indexLinks(tx, workspaceId, projectId, 'doc', id, initialBody)
    if (previous && kind === 'doc' && previous.title !== title)
      renameLinks(tx, grant, previous, title, origin, now)
    tx.insert(activity)
      .values({
        id: randomUUID(),
        workspaceId,
        entityId: id,
        actorId: grant.actor,
        createdAt: now,
        action: command.action + '_' + kind,
        before: previous ? { title: previous.title, parentId: previous.parentId } : {},
        after: { title, parentId, projectId },
        ...origin,
      })
      .run()
    return { id, revision }
  })
  publishChange(db, workspaceId)
  return result
}
