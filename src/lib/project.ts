import { frequencies } from './recurrence.ts'
import { ruleSchema } from './reminders.ts'
import { z } from 'zod'
export const id = z.string().min(1).max(128)
export const projectQuery = z.object({
  work: z.boolean().optional(),
  docs: z.boolean().optional(),
  docId: id.optional(),
  inbox: z.boolean().optional(),
  todos: z.boolean().optional(),
  workspaceId: id,
  projectId: id.optional(),
  issueId: id.optional(),
})
export const projectSearch = z.object({
  saved: id.optional().catch(undefined),
  doc: id.optional().catch(undefined),
  todo: id.optional().catch(undefined),
  peek: id.optional().catch(undefined),
  project: id.optional().catch(undefined),
  issue: id.optional().catch(undefined),
  // Used by push notification deep links to switch into the notification's workspace on open.
  workspace: id.optional().catch(undefined),
  // Set when an identity provider sends someone back without signing them in.
  error: id.optional().catch(undefined),
})
export const categories = ['Backlog', 'Todo', 'In Progress', 'Done', 'Cancelled'] as const
export const defaultStatuses = [
  ['Backlog', 'Backlog', '#a1a1aa'],
  ['Todo', 'Todo', '#71717a'],
  ['In Progress', 'In Progress', '#d97706'],
  ['Review', 'In Progress', '#5b5bd6'],
  ['Done', 'Done', '#16a34a'],
  ['Cancelled', 'Cancelled', '#71717a'],
] as const
export const color = z.string().regex(/^#[0-9a-f]{6}$/i)
export const priorities = ['None', 'Low', 'Medium', 'High', 'Urgent'] as const
export const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const
export const snoozeField = z.union([z.date(), z.literal('indefinite')]).nullable()
export const issueFields = z.strictObject({
  title: z.string().trim().min(1),
  body: z.string(),
  statusId: id,
  priority: z.enum(priorities),
  effort: z.string().nullable(),
  assigneeId: id.nullable(),
  labelIds: z.array(id),
  dueDate: z.iso.date().nullable().optional(),
  dueAt: z.date().nullable().optional(),
  snooze: snoozeField.optional(),
  reminders: z.array(ruleSchema).optional(),
})
export type IssueFields = z.infer<typeof issueFields>
export const todoFields = issueFields
  .omit({ statusId: true, body: true })
  .partial()
  .extend({
    done: z.boolean().optional(),
    recurrence: z.enum(frequencies).nullable().optional(),
  })
const projectName = z.string().trim().min(1).max(100)
const moveTodo = z.strictObject({ action: z.literal('moveTodo'), issueId: id, projectId: id })
const itemChange = {
  // Adds and removes single labels, so labels that someone else sets meanwhile are kept.
  labels: z.strictObject({ add: z.array(id), remove: z.array(id) }).optional(),
  // The values an undo wants to replace. If others are found, someone changed the item since.
  expected: todoFields
    .pick({
      priority: true,
      effort: true,
      assigneeId: true,
      dueDate: true,
      dueAt: true,
      snooze: true,
      done: true,
      recurrence: true,
    })
    .extend({ statusId: id.optional() })
    .optional(),
}
const editTodo = z.strictObject({
  action: z.literal('editTodo'),
  issueId: id,
  fields: todoFields,
  ...itemChange,
})
const update = z.strictObject({
  action: z.literal('update'),
  projectId: id,
  issueId: id,
  fields: issueFields.partial(),
  beforeId: id.nullable().optional(),
  // Puts the issue back at an earlier position of the target status.
  rank: z.string().min(1).max(500).optional(),
  ...itemChange,
})
export const projectCommand = z.discriminatedUnion('action', [
  moveTodo,
  z.strictObject({ action: z.literal('todo'), fields: todoFields.required({ title: true }) }),
  editTodo,
  z.strictObject({
    action: z.literal('comment'),
    issueId: id,
    projectId: id,
    body: z.string().trim().min(1),
  }),
  z.strictObject({
    action: z.literal('link'),
    issueId: id,
    projectId: id,
    targetId: id,
    type: z.enum(['parent', 'blocks', 'relates']),
    reverse: z.boolean(),
  }),
  z.strictObject({ action: z.literal('unlink'), issueId: id, projectId: id, relationId: id }),
  z.strictObject({
    action: z.literal('label'),
    projectId: id.nullable(),
    name: z.string().trim().min(1).max(64),
    color,
  }),
  z.strictObject({
    action: z.literal('issue'),
    projectId: id,
    // Without a status, the issue starts in the first Todo status of its project.
    fields: issueFields.extend({ statusId: id.optional() }),
  }),
  update,
  z.strictObject({ action: z.literal('deleteIssue'), projectId: id, issueId: id }),
  z.strictObject({
    action: z.literal('status'),
    projectId: id,
    statusId: id.optional(),
    category: z.enum(categories),
    name: z.string().trim().min(1).max(60),
    color,
  }),
  z.strictObject({ action: z.literal('renameProject'), projectId: id, name: projectName }),
  z.strictObject({
    action: z.literal('project'),
    name: projectName,
    key: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z][A-Z0-9]*$/),
    effortMode: z.enum(['points', 'sizes']),
  }),
])
export const projectRequest = z.strictObject({ workspaceId: id, command: projectCommand })
export type Command = z.infer<typeof projectCommand>
// Changes to several items that are saved together or not at all.
export const batchLimit = 500
export const batchRequest = z.strictObject({
  workspaceId: id,
  commands: z
    .array(z.discriminatedUnion('action', [update, editTodo, moveTodo]))
    .min(1)
    .max(batchLimit),
})
export type ItemCommand = z.infer<typeof batchRequest>['commands'][number]
export type ProjectQuery = z.infer<typeof projectQuery>

export const pinCommand = z.strictObject({
  kind: z.enum(['view', 'doc']),
  targetId: id,
  pinned: z.boolean(),
})
export const pinRequest = z.strictObject({ workspaceId: id, command: pinCommand })
export type PinCommand = z.infer<typeof pinCommand>

export const inboxCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('snooze'),
    id,
    choice: z.enum(['hour', 'evening', 'morning']),
  }),
  z.strictObject({ action: z.literal('read'), id }),
  z.strictObject({ action: z.literal('readAll') }),
])
export const inboxRequest = z.strictObject({ workspaceId: id, command: inboxCommand })
export type InboxCommand = z.infer<typeof inboxCommand>
