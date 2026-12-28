import { deleteHandedOver } from './external'
import { repeatTodo } from './repeat'
import { projectViews } from './views'
import { pinView } from './pins'
import { dueCount, workView } from './work'
import { wikiTargets, backlinks, indexLinks } from './wiki'
import { docView } from './docs'
import { inboxView } from './inbox'
import { publishChange } from './events'
import { recordChange, type Origin } from './activity'
import type { Tx } from './issues'
import { issueDetails, linkIssues, addComment } from './issue-details'
import { issueView, issueAction, todoAction, todoView } from './issues'
import { randomUUID } from 'node:crypto'
import { and, count, eq, getColumns, isNotNull, isNull, lte, notInArray, or } from 'drizzle-orm'
import { snoozeValue } from '../../lib/snooze'
import { file, project, status, issue, issueLabel, externalReference, sketch } from '../db/schema'
import {
  defaultStatuses,
  type Command,
  type ItemCommand,
  type ProjectQuery,
} from '../../lib/project'
import {
  accessibleIds,
  type Context,
  access,
  type ProjectAccess,
  WorkspaceError,
} from './workspaces'

export type { ProjectAccess } from './workspaces'
export async function projectView(
  ctx: Context,
  { workspaceId, projectId, issueId, todos, inbox, docs, docId, work }: ProjectQuery,
) {
  const grant = await access(ctx, workspaceId)
  const { db } = ctx
  const projects = db
    .select({ ...getColumns(project), icon: file.id })
    .from(project)
    .leftJoin(
      file,
      and(eq(file.workspaceId, workspaceId), eq(file.projectId, project.id), eq(file.kind, 'icon')),
    )
    .where(eq(project.workspaceId, workspaceId))
    .orderBy(project.createdAt)
    .all()
  // An issue shown beside another page names only itself.
  const target =
    projectId ??
    (issueId &&
      db
        .select({ id: issue.projectId })
        .from(issue)
        .where(and(eq(issue.workspaceId, workspaceId), eq(issue.id, issueId)))
        .get()?.id)
  const current = target ? projects.find((p) => p.id === target) : projects[0]
  const statuses = current
    ? db
        .select()
        .from(status)
        .where(and(eq(status.workspaceId, workspaceId), eq(status.projectId, current.id)))
        .orderBy(status.position)
        .all()
    : []
  const data = issueView(db, grant, current?.id)
  const detail =
    issueId && data.issues.some((i) => i.id === issueId) ? issueDetails(db, grant, issueId) : null
  const library = docs && current ? docView(db, grant, current.id, docId) : null
  const issueKey = detail ? data.issues.find((i) => i.id === issueId)?.key : null
  const links = library?.selected
    ? backlinks(db, grant, library.selected.title, current!.id)
    : issueKey
      ? backlinks(db, grant, issueKey)
      : []
  return {
    work: work ? workView(db, grant) : null,
    due: dueCount(db, grant),
    pins: pinView(db, grant),
    openIssues: openIssues(db, workspaceId),
    backlinks: links,
    targets: current && (docs || detail) ? wikiTargets(db, grant, current.id) : [],
    library,
    sketches:
      current && (docs || detail)
        ? db
            .select({
              id: sketch.id,
              name: sketch.name,
              revision: sketch.revision,
              parentId: sketch.parentId,
            })
            .from(sketch)
            .where(and(eq(sketch.workspaceId, workspaceId), eq(sketch.projectId, current.id)))
            .orderBy(sketch.nameKey)
            .all()
        : [],
    images:
      current && (docs || detail)
        ? db
            .select({ id: file.id, nameKey: file.nameKey })
            .from(file)
            .where(
              and(
                eq(file.workspaceId, workspaceId),
                eq(file.projectId, current.id),
                eq(file.kind, 'image'),
              ),
            )
            .all()
        : [],
    ...inboxView(db, grant, inbox),
    todos: todos
      ? accessibleIds(db, grant.actor).flatMap((id) => todoView(db, { ...grant, workspaceId: id }))
      : [],
    projects,
    views: current ? projectViews(db, grant, current.id) : [],
    current,
    canManage: grant.canManage,
    statuses,
    ...data,
    detail,
  }
}
function openIssues(db: Context['db'], workspaceId: string) {
  const now = new Date()
  const rows = db
    .select({ projectId: status.projectId, value: count() })
    .from(issue)
    .innerJoin(status, and(eq(status.id, issue.statusId), eq(status.workspaceId, workspaceId)))
    .where(
      and(
        eq(issue.workspaceId, workspaceId),
        notInArray(status.category, ['Done', 'Cancelled']),
        or(
          isNull(issue.snoozedAt),
          and(isNotNull(issue.snoozedUntil), lte(issue.snoozedUntil, now)),
        ),
      ),
    )
    .groupBy(status.projectId)
    .all()
  return Object.fromEntries(rows.map((row) => [row.projectId, row.value]))
}
export type ProjectView = Awaited<ReturnType<typeof projectView>>

export async function projectAction(
  ctx: Context,
  workspaceId: string,
  command: Command,
  origin: Origin = { source: 'ui' },
): Promise<string> {
  const grant = await access(ctx, workspaceId)
  return applyProjectAction(ctx.db, grant, command, origin)
}
// Either every change is saved or none, so a list is never left half changed.
export async function projectBatch(
  ctx: Context,
  workspaceId: string,
  commands: ItemCommand[],
  origin: Origin = { source: 'ui' },
) {
  const grant = await access(ctx, workspaceId)
  ctx.db.transaction((tx) => {
    for (const command of commands) runCommand(tx, grant, command, origin)
  })
  publishChange(ctx.db, workspaceId)
}
export function applyProjectAction(
  db: Context['db'],
  grant: ProjectAccess,
  command: Command,
  origin: Origin,
) {
  const id = db.transaction((tx) => runCommand(tx, grant, command, origin))
  publishChange(db, grant.workspaceId)
  return id
}

function runCommand(tx: Tx, grant: ProjectAccess, requested: Command, origin: Origin) {
  const { workspaceId } = grant
  const command =
    requested.action === 'update' || requested.action === 'editTodo'
      ? resolveChange(tx, grant, requested)
      : requested
  const entityId = recordChange(tx, grant, command, origin, () => applyCommand(tx, grant, command))
  if ((command.action === 'editTodo' || command.action === 'todo') && command.fields.done)
    repeatTodo(tx, grant, entityId, origin)
  if (command.action === 'comment')
    indexLinks(tx, workspaceId, command.projectId, 'comment', entityId, command.body)
  if (
    (command.action === 'issue' || command.action === 'update') &&
    command.fields.body !== undefined
  )
    indexLinks(tx, workspaceId, command.projectId, 'issue', entityId, command.fields.body)
  return entityId
}

// Compares and merges with what is stored now, inside the transaction that saves the change.
function resolveChange<T extends Extract<Command, { action: 'update' | 'editTodo' }>>(
  tx: Tx,
  { workspaceId }: ProjectAccess,
  command: T,
): T {
  const { expected, labels } = command
  if (!expected && !labels) return command
  const item = tx
    .select()
    .from(issue)
    .where(
      and(
        eq(issue.workspaceId, workspaceId),
        command.action === 'update'
          ? eq(issue.projectId, command.projectId)
          : isNull(issue.projectId),
        eq(issue.id, command.issueId),
      ),
    )
    .get()
  if (!item)
    throw new WorkspaceError(command.action === 'update' ? 'Issue not found.' : 'Todo not found.')
  const now = { ...item, done: !!item.completedAt, snooze: snoozeValue(item) }
  for (const [key, value] of Object.entries(expected ?? {}))
    if (JSON.stringify(value) !== JSON.stringify(now[key as keyof typeof now]))
      throw new WorkspaceError(
        (item.key ?? '“' + item.title + '”') + ' has changed since. Nothing was undone.',
      )
  if (!labels) return command
  const labelIds = new Set(
    tx
      .select({ id: issueLabel.labelId })
      .from(issueLabel)
      .where(and(eq(issueLabel.workspaceId, workspaceId), eq(issueLabel.issueId, item.id)))
      .all()
      .map((row) => row.id),
  )
  for (const id of labels.add) labelIds.add(id)
  for (const id of labels.remove) labelIds.delete(id)
  return { ...command, fields: { ...command.fields, labelIds: [...labelIds] } }
}

function applyCommand(tx: Tx, grant: ProjectAccess, command: Command) {
  const { workspaceId } = grant
  if (command.action === 'todo' || command.action === 'editTodo')
    return todoAction(tx, grant, command)
  if (command.action === 'comment') return addComment(tx, grant, command)
  if (command.action === 'deleteIssue') return deleteHandedOver(tx, grant, command)
  if (command.action === 'link' || command.action === 'unlink')
    return linkIssues(tx, grant, command)
  if (
    command.action !== 'project' &&
    command.action !== 'renameProject' &&
    command.action !== 'status'
  )
    return issueAction(tx, grant, command)
  if (!grant.canManage) throw new WorkspaceError('Only owners and admins can manage projects.')
  if (command.action === 'renameProject') {
    const { projectId, name } = command
    const renamed = tx
      .update(project)
      .set({ name })
      .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
      .run()
    if (!renamed.changes) throw new WorkspaceError('Project not found.')
    return projectId
  }
  if (command.action === 'status') {
    const { projectId, statusId, name, color, category } = command
    const scope = and(eq(status.workspaceId, workspaceId), eq(status.projectId, projectId))
    const existing = tx.select().from(status).where(scope).all()
    if (!existing.length) throw new WorkspaceError('Project not found.')
    if (existing.some((s) => s.id !== statusId && s.name.toLowerCase() === name.toLowerCase()))
      throw new WorkspaceError('Choose a different status name.')
    if (statusId) {
      const previous = existing.find((s) => s.id === statusId)
      if (!previous) throw new WorkspaceError('Status not found.')
      if (
        previous.category !== category &&
        !existing.some((s) => s.id !== statusId && s.category === previous.category)
      )
        throw new WorkspaceError('Keep at least one status in each category.')
      if (
        category !== previous.category &&
        tx
          .select({ id: issue.id })
          .from(issue)
          .innerJoin(
            externalReference,
            and(
              eq(externalReference.workspaceId, workspaceId),
              eq(externalReference.issueId, issue.id),
            ),
          )
          .where(
            and(
              eq(issue.workspaceId, workspaceId),
              eq(issue.projectId, projectId),
              eq(issue.statusId, statusId),
            ),
          )
          .get()
      )
        throw new WorkspaceError(
          'Synced issues use this status. Move them at the source or change the connector mapping first.',
        )
      tx.update(status)
        .set({ name, color, category })
        .where(and(scope, eq(status.id, statusId)))
        .run()
      return statusId
    }
    const id = randomUUID()
    tx.insert(status)
      .values({ id, workspaceId, projectId, name, color, category, position: existing.length })
      .run()
    return id
  }
  const { key, name, effortMode } = command
  if (
    tx
      .select()
      .from(project)
      .where(and(eq(project.workspaceId, workspaceId), eq(project.key, key)))
      .get()
  )
    throw new WorkspaceError('That key is already in use in this workspace.')
  const id = randomUUID()
  tx.insert(project).values({ id, workspaceId, key, name, effortMode, createdAt: new Date() }).run()
  tx.insert(status)
    .values(
      defaultStatuses.map(([name, category, color], position) => ({
        id: randomUUID(),
        workspaceId,
        projectId: id,
        name,
        category,
        color,
        position,
      })),
    )
    .run()
  return id
}
