import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { docCommand } from '../../lib/docs'
import { id, priorities, issueFields, projectCommand, todoFields } from '../../lib/project'
import { isSnoozed } from '../../lib/snooze'
import { project, status, issue } from '../db/schema'
import type { Database } from '../auth/registration'
import { memberAccess, WorkspaceError } from './workspaces'
import { applyDocAction, docView } from './docs'
import { applyProjectAction } from './projects'
import { issueView, todoView } from './issues'
import { issueDetails } from './issue-details'
import { backlinks } from './wiki'
import { searchIndex } from './search'

export type Agent = {
  userId: string
  workspaceId: string
  projectId: string | null
  scopes: string[]
  origin: { source: 'mcp' | 'api_key'; clientName: string }
}

const projectId = id.optional()
const issueId = id.describe('Issue ID or key such as WEB-12')
const fields = issueFields.partial().extend({
  dueAt: z.iso.datetime().nullable().optional(),
  snooze: z
    .union([z.iso.datetime(), z.literal('indefinite')])
    .nullable()
    .optional()
    .describe(
      'Snooze until a UTC ISO timestamp, "indefinite" to snooze indefinitely, or null to unsnooze.',
    ),
  done: z.boolean().optional(),
  recurrence: todoFields.shape.recurrence.describe(
    'Todos only. Repeat daily, weekly or monthly from the due date. Use null to stop.',
  ),
})
const createFields = fields.required({ title: true })
const docId = id
export const tools = {
  list_projects: ['List permitted projects, statuses and labels.', 'read', z.strictObject({})],
  search: [
    'Search docs, issues and comments by word prefixes or issue key.',
    'read',
    z.strictObject({ query: z.string().trim().min(1).max(512), projectId }),
  ],
  list_issues: [
    'List issues with optional filters. Set projectId to null for todos only.',
    'read',
    z.strictObject({
      projectId: projectId.nullable(),
      statusId: id.optional(),
      labelId: id.optional(),
      assigneeId: id.nullable().optional(),
      priority: z.enum(priorities).optional(),
      snoozed: z
        .boolean()
        .optional()
        .describe('Filter by snoozed state: true for snoozed only, false for active only.'),
    }),
  ],
  get_issue: [
    'Get an issue or todo including comments, relations and linked documents.',
    'read',
    z.strictObject({ issueId }),
  ],
  create_issue: [
    'Create an issue. Omit projectId for a todo, which has no body or statusId. Use dueAt in UTC or dueDate for an all-day deadline.',
    'write',
    createFields.extend({ projectId }),
  ],
  update_issue: [
    'Change only the specified fields. Use statusId to move an issue, done for todos.',
    'write',
    fields.extend({ issueId }),
  ],
  add_comment: [
    'Post a Markdown comment on a project issue.',
    'write',
    z.strictObject({ issueId, body: z.string().trim().min(1) }),
  ],
  get_doc: [
    'Read Markdown, revision and backlinks.',
    'read',
    z.strictObject({ projectId: id, docId }),
  ],
  create_doc: [
    'Create a Markdown document.',
    'write',
    z.strictObject({
      projectId: id,
      title: z.string().trim().min(1),
      parentId: id.nullable().optional(),
      body: z.string().optional(),
    }),
  ],
  update_doc: [
    'Replace Markdown using the current revision from get_doc.',
    'write',
    z.strictObject({ projectId: id, docId, revision: z.int().positive(), body: z.string() }),
  ],
} as const
export type Tool = keyof typeof tools
type Args = { [K in Tool]: { name: K; data: z.infer<(typeof tools)[K][2]> } }[Tool]

export function runTool(db: Database, agent: Agent, name: Tool, input: unknown) {
  const { workspaceId, origin, projectId: limit } = agent
  const grant = memberAccess(db, agent.userId, workspaceId)
  if (!agent.scopes.includes(tools[name][1])) throw new WorkspaceError('Missing required scope.')
  const args = { name, data: tools[name][2].parse(input) } as Args
  const allowed = (id: string | null) => !limit || limit === id
  function check(id: string | null) {
    if (!allowed(id)) throw new WorkspaceError('Outside project scope.')
  }
  function projects() {
    return db
      .select()
      .from(project)
      .where(and(eq(project.workspaceId, workspaceId), limit ? eq(project.id, limit) : undefined))
      .all()
  }
  function statuses(id: string) {
    return db
      .select()
      .from(status)
      .where(and(eq(status.workspaceId, workspaceId), eq(status.projectId, id)))
      .orderBy(status.position)
      .all()
  }
  function write(command: unknown) {
    return { id: applyProjectAction(db, grant, projectCommand.parse(command), origin) }
  }
  function refs(key: string, projectId?: string) {
    return backlinks(db, grant, key, projectId).filter((r) => allowed(r.projectId))
  }
  function find(key: string) {
    const item = db
      .select()
      .from(issue)
      .where(
        and(
          eq(issue.workspaceId, workspaceId),
          limit ? eq(issue.projectId, limit) : undefined,
          /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(key)
            ? eq(issue.key, key.toUpperCase())
            : eq(issue.id, key),
        ),
      )
      .get()
    if (!item) throw new WorkspaceError('Issue not found.')
    return item
  }
  switch (args.name) {
    case 'list_projects':
      return projects().map((p) => ({
        id: p.id,
        key: p.key,
        name: p.name,
        effortMode: p.effortMode,
        statuses: statuses(p.id),
        labels: issueView(db, grant, p.id).labels,
      }))
    case 'search': {
      if (args.data.projectId) check(args.data.projectId)
      return searchIndex(db, grant, args.data.query, args.data.projectId ?? limit ?? undefined)
    }
    case 'list_issues': {
      const f = args.data
      if (f.projectId !== undefined) check(f.projectId)
      const rows = projects()
        .filter((p) => f.projectId === undefined || p.id === f.projectId)
        .flatMap((p) => issueView(db, grant, p.id).issues)
      if (!limit && !f.projectId)
        for (const t of todoView(db, grant))
          rows.push({ ...t, external: null, labelIds: t.labels.map((l) => l.id) })
      return rows.filter(
        (r) =>
          (!f.statusId || f.statusId === r.statusId) &&
          (!f.labelId || r.labelIds.includes(f.labelId)) &&
          (!f.priority || f.priority === r.priority) &&
          (f.assigneeId === undefined || f.assigneeId === r.assigneeId) &&
          (f.snoozed === undefined || isSnoozed(r) === f.snoozed),
      )
    }
    case 'get_issue': {
      const item = find(args.data.issueId)
      if (!item.projectId) return todoView(db, grant).find((t) => t.id === item.id)
      const { comments, relations } = issueDetails(db, grant, item.id)
      return {
        ...issueView(db, grant, item.projectId).issues.find((i) => i.id === item.id),
        comments,
        relations: relations.filter((r) => allowed(r.target.projectId)),
        backlinks: refs(item.key!),
      }
    }
    case 'create_issue': {
      const { projectId, dueAt, snooze, ...data } = args.data
      check(projectId ?? null)
      const fields = {
        ...data,
        ...(dueAt === undefined ? {} : { dueAt: dueAt ? new Date(dueAt) : null }),
        ...(snooze === undefined
          ? {}
          : { snooze: snooze === 'indefinite' || snooze === null ? snooze : new Date(snooze) }),
      }
      if (!projectId) {
        if ('body' in fields || 'statusId' in fields)
          throw new WorkspaceError('Todos have no body or status. Set projectId or omit them.')
        return write({ action: 'todo', fields })
      }
      return write({
        action: 'issue',
        projectId,
        fields: {
          statusId: statuses(projectId).find((s) => s.category === 'Todo')?.id,
          priority: 'None',
          body: '',
          labelIds: [],
          assigneeId: null,
          effort: null,
          ...fields,
        },
      })
    }
    case 'update_issue': {
      const { issueId, dueAt, snooze, ...data } = args.data
      const item = find(issueId)
      const fields = {
        ...data,
        ...(dueAt === undefined ? {} : { dueAt: dueAt ? new Date(dueAt) : null }),
        ...(snooze === undefined
          ? {}
          : { snooze: snooze === 'indefinite' || snooze === null ? snooze : new Date(snooze) }),
      }
      if (!Object.keys(fields).length) throw new WorkspaceError('Specify fields to change.')
      return write(
        item.projectId
          ? { action: 'update', projectId: item.projectId, issueId: item.id, fields }
          : { action: 'editTodo', issueId: item.id, fields },
      )
    }
    case 'add_comment': {
      const item = find(args.data.issueId)
      return write({
        action: 'comment',
        issueId: item.id,
        projectId: item.projectId,
        body: args.data.body,
      })
    }
    case 'get_doc': {
      const { docId, projectId } = args.data
      check(projectId)
      const item = docView(db, grant, projectId, docId).selected
      if (!item) throw new WorkspaceError('Document not found.')
      return { ...item, backlinks: refs(item.title, projectId) }
    }
    case 'create_doc': {
      const { projectId, title, parentId, body } = args.data
      check(projectId)
      return applyDocAction(
        db,
        grant,
        projectId,
        docCommand.parse({ action: 'create', kind: 'doc', parentId: parentId ?? null, title }),
        origin,
        body,
      )
    }
    case 'update_doc': {
      const { projectId, docId, body, revision } = args.data
      check(projectId)
      return applyDocAction(
        db,
        grant,
        projectId,
        { action: 'save', id: docId, revision, body },
        origin,
      )
    }
  }
}
