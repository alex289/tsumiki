import type { Rule } from '../../lib/reminders.ts'
import { categories, priorities } from '../../lib/project.ts'
import { sql } from 'drizzle-orm'
import {
  type AnySQLiteColumn,
  check,
  integer,
  index,
  uniqueIndex,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core'
import { registrationModes, themes } from '../../lib/workspace.ts'

// Instance-wide registration override. Workspace content lives in separate tables.
export const instanceSettings = sqliteTable(
  'instance_settings',
  {
    id: integer('id').primaryKey(),
    registration: text('registration', { enum: registrationModes }).notNull(),
  },
  (table) => [check('singleton', sql`${table.id} = 1`)],
)

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' })
const createdAt = () => timestamp('created_at').notNull()
const updatedAt = () =>
  timestamp('updated_at')
    .notNull()
    .$onUpdate(() => new Date())

export const user = sqliteTable(
  'user',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
    image: text('image'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    timedMinutes: integer('timed_minutes'),
    allDayTime: text('all_day_time'),
    theme: text('theme', { enum: themes }).notNull().default('system'),
    timeZone: text('time_zone').notNull().default('UTC'),
    instanceAdmin: integer('instance_admin', { mode: 'boolean' }).notNull().default(false),
    // Only the first registration can claim the setup slot, even under concurrent signups.
    initialUser: integer('initial_user', { mode: 'boolean' }),
  },
  (table) => [
    uniqueIndex('initial_user_once')
      .on(table.initialUser)
      .where(sql`${table.initialUser} = 1`),
  ],
)

const userId = () =>
  text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' })
export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: userId(),
    activeOrganizationId: text('active_workspace_id'),
  },
  (table) => [index('session_user').on(table.userId)],
)

export const passkey = sqliteTable(
  'passkey',
  {
    id: text('id').primaryKey(),
    name: text('name'),
    userId: userId(),
    credentialID: text('credential_id').notNull().unique(),
    publicKey: text('public_key').notNull(),
    counter: integer('counter').notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: integer('backed_up', { mode: 'boolean' }).notNull(),
    transports: text('transports'),
    createdAt: createdAt(),
    aaguid: text('aaguid'),
  },
  (table) => [index('passkey_user').on(table.userId)],
)

export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    providerId: text('provider_id').notNull(),
    accountId: text('account_id').notNull(),
    userId: userId(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('account_user').on(table.userId),
    uniqueIndex('account_provider').on(table.providerId, table.accountId),
  ],
)

export const verification = sqliteTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('verification_identifier').on(table.identifier)],
)

export const organization = sqliteTable('organization', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  logo: text('logo'),
  metadata: text('metadata'),
  createdAt: createdAt(),
  personalOwnerId: text('personal_owner_id')
    .unique()
    .references(() => user.id, { onDelete: 'cascade' }),
})

// Better Auth calls workspaces organizations in its adapter.
const workspaceId = () =>
  text('workspace_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' })
export const member = sqliteTable(
  'member',
  {
    id: text('id').primaryKey(),
    organizationId: workspaceId(),
    userId: userId(),
    role: text('role', { enum: ['owner', 'admin', 'member'] }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('workspace_membership').on(table.organizationId, table.userId),
    index('member_user').on(table.userId),
  ],
)

export const invitation = sqliteTable(
  'invitation',
  {
    id: text('id').primaryKey(),
    organizationId: workspaceId(),
    email: text('email').notNull(),
    role: text('role'),
    status: text('status').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: createdAt(),
    inviterId: text('inviter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [
    index('invitation_workspace').on(table.organizationId),
    index('invitation_email').on(table.email),
  ],
)

export const project = sqliteTable(
  'project',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    effortMode: text('effort_mode', { enum: ['points', 'sizes'] }).notNull(),
    nextNumber: integer('next_number').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('project_key').on(t.workspaceId, t.key)],
)
export const status = sqliteTable(
  'status',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    category: text('category', { enum: categories }).notNull(),
    color: text('color').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [uniqueIndex('project_status_name').on(t.workspaceId, t.projectId, t.name)],
)

export const label = sqliteTable(
  'label',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    projectId: text('project_id').references(() => project.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull(),
  },
  (t) => [index('label_workspace').on(t.workspaceId, t.projectId)],
)
export const issue = sqliteTable(
  'issue',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    projectId: text('project_id').references(() => project.id, { onDelete: 'cascade' }),
    key: text('key'),
    completedAt: timestamp('completed_at'),
    dueDate: text('due_date'),
    dueAt: timestamp('due_at'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    statusId: text('status_id').references(() => status.id),
    priority: text('priority', { enum: priorities }).notNull(),
    effort: text('effort'),
    assigneeId: text('assignee_id').references(() => user.id, { onDelete: 'set null' }),
    rank: text('rank').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('workspace_todos').on(t.workspaceId, t.projectId, t.completedAt),
    uniqueIndex('issue_key').on(t.workspaceId, t.key),
    uniqueIndex('issue_rank').on(t.workspaceId, t.projectId, t.statusId, t.rank),
  ],
)
export const issueLabel = sqliteTable(
  'issue_label',
  {
    workspaceId: workspaceId(),
    issueId: text('issue_id')
      .notNull()
      .references(() => issue.id, { onDelete: 'cascade' }),
    labelId: text('label_id')
      .notNull()
      .references(() => label.id, { onDelete: 'cascade' }),
  },
  (t) => [uniqueIndex('issue_label_unique').on(t.workspaceId, t.issueId, t.labelId)],
)

export const relation = sqliteTable(
  'relation',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    sourceId: text('source_id')
      .notNull()
      .references(() => issue.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => issue.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['blocks', 'parent', 'relates'] }).notNull(),
  },
  (t) => [
    uniqueIndex('issue_relation').on(t.workspaceId, t.sourceId, t.type, t.targetId),
    index('relation_target').on(t.workspaceId, t.targetId),
  ],
)
export const comment = sqliteTable(
  'comment',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    issueId: text('issue_id')
      .notNull()
      .references(() => issue.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('comments_by_issue').on(t.workspaceId, t.issueId, t.createdAt)],
)

export type ChangeSet = Record<string, string | string[] | null>
export const activity = sqliteTable(
  'activity',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    issueId: text('issue_id').references(() => issue.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => user.id),
    entityId: text('entity_id').notNull(),
    action: text('action').notNull(),
    source: text('source', { enum: ['ui', 'mcp', 'api_key', 'connector'] }).notNull(),
    clientName: text('client_name'),
    before: text('before', { mode: 'json' }).$type<ChangeSet>().notNull(),
    after: text('after', { mode: 'json' }).$type<ChangeSet>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('issue_activity').on(t.workspaceId, t.issueId, t.createdAt)],
)

const issueId = () =>
  text('issue_id')
    .notNull()
    .references(() => issue.id, { onDelete: 'cascade' })
export const reminder = sqliteTable(
  'reminder',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    issueId: issueId(),
    userId: userId(),
    rule: text('rule', { mode: 'json' }).$type<Rule>().notNull(),
    fireAt: timestamp('fire_at').notNull(),
    sentAt: timestamp('sent_at'),
  },
  (t) => [
    index('pending_reminders')
      .on(t.workspaceId, t.fireAt)
      .where(sql`${t.sentAt} is null`),
    index('personal_reminders').on(t.workspaceId, t.userId, t.issueId),
  ],
)

export const notification = sqliteTable(
  'notification',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    issueId: issueId(),
    userId: userId(),
    kind: text('kind', {
      enum: ['reminder', 'overdue', 'assigned', 'mention', 'comment', 'status'],
    }).notNull(),
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    description: text('description'),
    clientName: text('client_name'),
    deliveryKey: text('delivery_key'),
    createdAt: createdAt(),
    readAt: timestamp('read_at'),
  },
  (t) => [
    index('recipient_feed').on(t.workspaceId, t.userId, t.createdAt),
    uniqueIndex('delivery_once').on(t.workspaceId, t.userId, t.issueId, t.deliveryKey),
  ],
)

export const watcher = sqliteTable(
  'watcher',
  {
    workspaceId: workspaceId(),
    issueId: issueId(),
    userId: userId(),
  },
  (t) => [uniqueIndex('issue_watcher').on(t.workspaceId, t.issueId, t.userId)],
)

export const doc = sqliteTable(
  'doc',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['doc', 'folder'] }).notNull(),
    title: text('title').notNull(),
    titleKey: text('title_key').notNull(),
    parentId: text('parent_id').references((): AnySQLiteColumn => doc.id),
    body: text('body').notNull().default(''),
    revision: integer('revision').notNull().default(1),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('project_doc_title')
      .on(t.workspaceId, t.projectId, t.titleKey)
      .where(sql`${t.kind}='doc'`),
    uniqueIndex('sibling_folder_name')
      .on(t.workspaceId, t.projectId, t.parentId, t.titleKey)
      .where(sql`${t.kind}='folder'`),
    uniqueIndex('root_folder_name')
      .on(t.workspaceId, t.projectId, t.titleKey)
      .where(sql`${t.kind}='folder' and ${t.parentId} is null`),
    index('project_tree').on(t.workspaceId, t.projectId, t.parentId),
  ],
)

// Keep unresolved targets too, so a link works as soon as its destination exists.
export const wikiLink = sqliteTable(
  'wiki_link',
  {
    workspaceId: workspaceId(),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    sourceKind: text('source_kind', { enum: ['doc', 'issue', 'comment'] }).notNull(),
    sourceId: text('source_id').notNull(),
    targetKey: text('target_key').notNull(),
  },
  (t) => [
    uniqueIndex('wiki_source').on(t.workspaceId, t.sourceKind, t.sourceId, t.targetKey),
    index('wiki_target').on(t.workspaceId, t.targetKey, t.projectId),
  ],
)
