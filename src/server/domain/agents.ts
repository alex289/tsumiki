import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { docCommand } from '../../lib/docs'
import { id, priorities, issueFields, projectCommand, todoFields } from '../../lib/project'
import { isSnoozed } from '../../lib/snooze'
import { organization, project, status, issue } from '../db/schema'
import type { Database } from '../auth/registration'
import { memberAccess, WorkspaceError, type ProjectAccess } from './workspaces'
import { applyDocAction, docView } from './docs'
import { applyProjectAction } from './projects'
import { issueView, todoView } from './issues'
import { issueDetails } from './issue-details'
import { backlinks } from './wiki'
import { searchIndex } from './search'

export type Agent = {
  userId: string
  workspaceIds: string[]
  // Only set for a single workspace.
  projectId: string | null
  scopes: string[]
  origin: { source: 'mcp' | 'api_key'; clientName: string }
}

const projectId = id.optional()
const issueId = id.describe('Issue ID or key such as WEB-12')
const workspaceId = id
  .optional()
  .describe('Workspace ID from list_workspaces. Omit it to cover all permitted workspaces.')
const issueWorkspace = id
  .optional()
  .describe('Workspace ID. Only needed if the issue key exists in several workspaces.')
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
  list_workspaces: ['List permitted workspaces.', 'read', z.strictObject({})],
  list_projects: [
    'List permitted projects, statuses and labels.',
    'read',
    z.strictObject({ workspaceId }),
  ],
  search: [
    'Search docs, issues and comments by word prefixes or issue key.',
    'read',
    z.strictObject({ query: z.string().trim().min(1).max(512), projectId, workspaceId }),
  ],
  list_issues: [
    'List issues with optional filters. Set projectId to null for todos only.',
    'read',
    z.strictObject({
      projectId: projectId.nullable(),
      workspaceId,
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
    z.strictObject({ issueId, workspaceId: issueWorkspace }),
  ],
  create_issue: [
    'Create an issue. Omit projectId for a todo, which has no body or statusId. Use dueAt in UTC or dueDate for an all-day deadline.',
    'write',
    createFields.extend({
      projectId,
      workspaceId: id
        .optional()
        .describe('Workspace ID of a todo. Required if several workspaces are permitted.'),
    }),
  ],
  update_issue: [
    'Change only the specified fields. Use statusId to move an issue, done for todos.',
    'write',
    fields.extend({ issueId, workspaceId: issueWorkspace }),
  ],
  add_comment: [
    'Post a Markdown comment on a project issue.',
    'write',
    z.strictObject({
      issueId,
      workspaceId: issueWorkspace,
      body: z.string().trim().min(1),
    }),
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
  const { origin, projectId: limit } = agent
  const permitted = agent.workspaceIds.map((id) => memberAccess(db, agent.userId, id))
  if (!agent.scopes.includes(tools[name][1])) throw new WorkspaceError('Missing required scope.')
  const args = { name, data: tools[name][2].parse(input) } as Args
  const requested = 'workspaceId' in args.data ? args.data.workspaceId : undefined
  // The workspaces this call may touch.
  const grants = permitted.filter((g) => !requested || g.workspaceId === requested)
  if (!grants.length) throw new WorkspaceError('Outside workspace scope.')
  const allowed = (id: string | null) => !limit || limit === id
  function check(id: string | null) {
    if (!allowed(id)) throw new WorkspaceError('Outside project scope.')
  }
  function workspaces(among: ProjectAccess[]) {
    const ids = among.map((g) => g.workspaceId)
    return db
      .select({
        id: organization.id,
        name: organization.name,
        personalOwnerId: organization.personalOwnerId,
      })
      .from(organization)
      .where(inArray(organization.id, ids))
      .orderBy(organization.createdAt)
      .all()
      .map(({ personalOwnerId, ...row }) => ({ ...row, personal: !!personalOwnerId }))
  }
  // Never guesses between workspaces. The message lets the agent repeat the call with an ID.
  function only<T extends { grant: ProjectAccess }>(matches: T[], reason: string) {
    if (matches.length === 1) return matches[0]
    const options = workspaces(matches.map((m) => m.grant)).map((w) => `${w.name} (${w.id})`)
    throw new WorkspaceError(`${reason} Set workspaceId to one of: ${options.join(', ')}.`)
  }
  function projects({ workspaceId }: ProjectAccess) {
    return db
      .select()
      .from(project)
      .where(and(eq(project.workspaceId, workspaceId), limit ? eq(project.id, limit) : undefined))
      .all()
  }
  function projectGrant(id: string) {
    check(id)
    const grant = grants.find((g) => projects(g).some((p) => p.id === id))
    if (!grant) throw new WorkspaceError('Project not found.')
    return grant
  }
  function statuses({ workspaceId }: ProjectAccess, id: string) {
    return db
      .select()
      .from(status)
      .where(and(eq(status.workspaceId, workspaceId), eq(status.projectId, id)))
      .orderBy(status.position)
      .all()
  }
  function write(grant: ProjectAccess, command: unknown) {
    return { id: applyProjectAction(db, grant, projectCommand.parse(command), origin) }
  }
  function refs(grant: ProjectAccess, key: string, projectId?: string) {
    return backlinks(db, grant, key, projectId).filter((r) => allowed(r.projectId))
  }
  function find(key: string) {
    const matches = grants.flatMap((grant) =>
      db
        .select()
        .from(issue)
        .where(
          and(
            eq(issue.workspaceId, grant.workspaceId),
            limit ? eq(issue.projectId, limit) : undefined,
            /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(key)
              ? eq(issue.key, key.toUpperCase())
              : eq(issue.id, key),
          ),
        )
        .all()
        .map((item) => ({ grant, item })),
    )
    if (!matches.length) throw new WorkspaceError('Issue not found.')
    return only(matches, `${key} exists in several workspaces.`)
  }
  switch (args.name) {
    case 'list_workspaces':
      return workspaces(grants)
    case 'list_projects':
      return grants.flatMap((grant) =>
        projects(grant).map((p) => ({
          id: p.id,
          workspaceId: p.workspaceId,
          key: p.key,
          name: p.name,
          effortMode: p.effortMode,
          statuses: statuses(grant, p.id),
          labels: issueView(db, grant, p.id).labels,
        })),
      )
    case 'search': {
      if (args.data.projectId) check(args.data.projectId)
      return searchIndex(db, grants, args.data.query, args.data.projectId ?? limit ?? undefined)
    }
    case 'list_issues': {
      const f = args.data
      if (f.projectId !== undefined) check(f.projectId)
      const rows = grants.flatMap((grant) => {
        const rows = projects(grant)
          .filter((p) => f.projectId === undefined || p.id === f.projectId)
          .flatMap((p) => issueView(db, grant, p.id).issues)
        if (!limit && !f.projectId)
          for (const t of todoView(db, grant))
            rows.push({ ...t, external: null, labelIds: t.labels.map((l) => l.id) })
        return rows
      })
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
      const { grant, item } = find(args.data.issueId)
      if (!item.projectId) return todoView(db, grant).find((t) => t.id === item.id)
      const { comments, relations } = issueDetails(db, grant, item.id)
      return {
        ...issueView(db, grant, item.projectId).issues.find((i) => i.id === item.id),
        comments,
        relations: relations.filter((r) => allowed(r.target.projectId)),
        backlinks: refs(grant, item.key!),
      }
    }
    case 'create_issue': {
      const { projectId, workspaceId: _, dueAt, snooze, ...data } = args.data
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
        const { grant } = only(
          grants.map((grant) => ({ grant })),
          'A todo needs a workspace.',
        )
        return write(grant, { action: 'todo', fields })
      }
      const grant = projectGrant(projectId)
      return write(grant, {
        action: 'issue',
        projectId,
        fields: {
          statusId: statuses(grant, projectId).find((s) => s.category === 'Todo')?.id,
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
      const { issueId, workspaceId: _, dueAt, snooze, ...data } = args.data
      const { grant, item } = find(issueId)
      const fields = {
        ...data,
        ...(dueAt === undefined ? {} : { dueAt: dueAt ? new Date(dueAt) : null }),
        ...(snooze === undefined
          ? {}
          : { snooze: snooze === 'indefinite' || snooze === null ? snooze : new Date(snooze) }),
      }
      if (!Object.keys(fields).length) throw new WorkspaceError('Specify fields to change.')
      return write(
        grant,
        item.projectId
          ? { action: 'update', projectId: item.projectId, issueId: item.id, fields }
          : { action: 'editTodo', issueId: item.id, fields },
      )
    }
    case 'add_comment': {
      const { grant, item } = find(args.data.issueId)
      return write(grant, {
        action: 'comment',
        issueId: item.id,
        projectId: item.projectId,
        body: args.data.body,
      })
    }
    case 'get_doc': {
      const { docId, projectId } = args.data
      const grant = projectGrant(projectId)
      const item = docView(db, grant, projectId, docId).selected
      if (!item) throw new WorkspaceError('Document not found.')
      return { ...item, backlinks: refs(grant, item.title, projectId) }
    }
    case 'create_doc': {
      const { projectId, title, parentId, body } = args.data
      const grant = projectGrant(projectId)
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
      const grant = projectGrant(projectId)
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
