import { frequencies, type Anchor } from '../../lib/recurrence.ts'
import type { Filters } from '../../lib/views.ts'
import {
  providers,
  processes,
  type Mapping,
  type IdentityMapping,
  type ExternalLabel,
} from '../../lib/connectors.ts'
import type { Rule } from '../../lib/reminders.ts'
import { categories, priorities } from '../../lib/project.ts'
import { sql } from 'drizzle-orm'
import {
  type AnySQLiteColumn,
  blob,
  check,
  integer,
  index,
  uniqueIndex,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core'
import { imageTypes } from '../../lib/files.ts'
import { registrationModes, themes } from '../../lib/workspace.ts'
import {
  destinationChannels,
  destinationScopes,
  kinds,
  type Kind,
  type NotificationSettings,
  type SharedEvent,
} from '../../lib/notifications.ts'

// Use uniqueIndex() instead of .unique(). The migrations created unique indexes, and drizzle-kit
// would rebuild every table with .unique() to turn them into column constraints.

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
    email: text('email').notNull(),
    emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
    image: text('image'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    calendarHash: text('calendar_hash'),
    timedMinutes: integer('timed_minutes'),
    allDayTime: text('all_day_time'),
    theme: text('theme', { enum: themes }).notNull().default('system'),
    timeZone: text('time_zone').notNull().default('UTC'),
    notificationSettings: text('notification_settings', {
      mode: 'json',
    }).$type<NotificationSettings>(),
    instanceAdmin: integer('instance_admin', { mode: 'boolean' }).notNull().default(false),
    // Only the first registration can claim the setup slot, even under concurrent signups.
    initialUser: integer('initial_user', { mode: 'boolean' }),
  },
  (table) => [
    uniqueIndex('user_email_unique').on(table.email),
    uniqueIndex('calendar_user').on(table.calendarHash),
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
    token: text('token').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: userId(),
    activeOrganizationId: text('active_workspace_id'),
  },
  (table) => [
    uniqueIndex('session_token_unique').on(table.token),
    index('session_user').on(table.userId),
  ],
)

export const passkey = sqliteTable(
  'passkey',
  {
    id: text('id').primaryKey(),
    name: text('name'),
    userId: userId(),
    credentialID: text('credential_id').notNull(),
    publicKey: text('public_key').notNull(),
    counter: integer('counter').notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: integer('backed_up', { mode: 'boolean' }).notNull(),
    transports: text('transports'),
    createdAt: createdAt(),
    aaguid: text('aaguid'),
  },
  (table) => [
    uniqueIndex('passkey_credential_id_unique').on(table.credentialID),
    index('passkey_user').on(table.userId),
  ],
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

export const organization = sqliteTable(
  'organization',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    logo: text('logo'),
    metadata: text('metadata'),
    createdAt: createdAt(),
    personalOwnerId: text('personal_owner_id').references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('organization_slug_unique').on(t.slug),
    uniqueIndex('organization_personal_owner_id_unique').on(t.personalOwnerId),
  ],
)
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

// Uploaded files. Never select data in a list, it can be large.
export const file = sqliteTable(
  'file',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    // An icon without a project belongs to the workspace.
    projectId: text('project_id').references(() => project.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['icon', 'image'] }).notNull(),
    // Only images have a name, and a folder if they come from a vault.
    name: text('name'),
    nameKey: text('name_key'),
    parentId: text('parent_id').references((): AnySQLiteColumn => doc.id),
    type: text('type', { enum: imageTypes }).notNull(),
    data: blob('data', { mode: 'buffer' }).notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    // Contains all columns of the lists. Otherwise SQLite reads every image to get to its name.
    index('file_list').on(t.workspaceId, t.projectId, t.kind, t.nameKey, t.name, t.parentId, t.id),
    uniqueIndex('workspace_icon')
      .on(t.workspaceId)
      .where(sql`${t.kind} = 'icon' and ${t.projectId} is null`),
    uniqueIndex('project_icon')
      .on(t.projectId)
      .where(sql`${t.kind} = 'icon'`),
    uniqueIndex('project_image_name')
      .on(t.projectId, t.nameKey)
      .where(sql`${t.kind} = 'image'`),
  ],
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
    recurrence: text('recurrence', { enum: frequencies }),
    repeatAnchor: text('repeat_anchor', { mode: 'json' }).$type<Anchor>(),
    nextTodoId: text('next_todo_id'),
    dueDate: text('due_date'),
    dueAt: timestamp('due_at'),
    snoozedAt: timestamp('snoozed_at'),
    snoozedUntil: timestamp('snoozed_until'),
    snoozedBy: text('snoozed_by').references(() => user.id, { onDelete: 'set null' }),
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
    index('pending_snoozes')
      .on(t.workspaceId, t.snoozedUntil)
      .where(sql`${t.snoozedAt} is not null and ${t.snoozedUntil} is not null`),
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

// Invitation notices live in the recipient’s personal workspace.
export const notification = sqliteTable(
  'notification',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    issueId: text('issue_id').references(() => issue.id, { onDelete: 'cascade' }),
    docId: text('doc_id').references((): AnySQLiteColumn => doc.id, { onDelete: 'cascade' }),
    invitationId: text('invitation_id').references(() => invitation.id, { onDelete: 'cascade' }),
    userId: userId(),
    kind: text('kind', { enum: kinds }).notNull(),
    included: text('included', { mode: 'json' }).$type<Kind[]>(),
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    description: text('description'),
    clientName: text('client_name'),
    deliveryKey: text('delivery_key'),
    // Hidden entries still feed external channels and keep deliveries idempotent.
    inbox: integer('inbox', { mode: 'boolean' }).notNull().default(true),
    count: integer('count').notNull().default(1),
    windowStart: timestamp('window_start'),
    createdAt: createdAt(),
    readAt: timestamp('read_at'),
  },
  (t) => [
    index('recipient_feed').on(t.workspaceId, t.userId, t.createdAt),
    uniqueIndex('delivery_once').on(t.workspaceId, t.userId, t.issueId, t.deliveryKey),
    uniqueIndex('loose_delivery_once')
      .on(t.workspaceId, t.userId, t.deliveryKey)
      .where(sql`${t.issueId} is null`),
    index('recipient_invitations').on(t.userId, t.kind),
  ],
)

// Shared destinations belong to a workspace or project, personal ones to their owner's
// personal workspace. The webhook URL is a secret and only stored encrypted.
export const destination = sqliteTable(
  'destination',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    scope: text('scope', { enum: destinationScopes }).notNull(),
    projectId: text('project_id').references(() => project.id, { onDelete: 'cascade' }),
    userId: userId(),
    channel: text('channel', { enum: destinationChannels }).notNull(),
    name: text('name').notNull(),
    secret: text('secret').notNull(),
    hint: text('hint').notNull(),
    events: text('events', { mode: 'json' }).$type<SharedEvent[]>().notNull(),
    createdAt: createdAt(),
    lastSentAt: timestamp('last_sent_at'),
    lastError: text('last_error'),
  },
  (t) => [index('workspace_destinations').on(t.workspaceId, t.scope, t.projectId)],
)

export type DeliveryLine = { text: string; at: string; events: (Kind | SharedEvent)[] }
export type DeliverySubject = { title: string; path: string }
// Outbox for external channels. workspaceId is the workspace the event happened in.
export const delivery = sqliteTable(
  'delivery',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    destinationId: text('destination_id')
      .notNull()
      .references(() => destination.id, { onDelete: 'cascade' }),
    issueId: text('issue_id').references(() => issue.id, { onDelete: 'cascade' }),
    subject: text('subject', { mode: 'json' }).$type<DeliverySubject>(),
    lines: text('lines', { mode: 'json' }).$type<DeliveryLine[]>().notNull(),
    dueAt: timestamp('due_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    createdAt: createdAt(),
    sentAt: timestamp('sent_at'),
    failedAt: timestamp('failed_at'),
  },
  (t) => [
    index('pending_deliveries')
      .on(t.dueAt)
      .where(sql`${t.sentAt} is null and ${t.failedAt} is null`),
    index('destination_bundle').on(t.destinationId, t.issueId),
  ],
)

// Instance-wide VAPID key pair for Web Push. The private key is encrypted at rest.
export const vapidKey = sqliteTable(
  'vapid_key',
  {
    id: integer('id').primaryKey(),
    publicKey: text('public_key').notNull(),
    privateKey: text('private_key').notNull(),
    createdAt: createdAt(),
  },
  (table) => [check('vapid_singleton', sql`${table.id} = 1`)],
)

// Browser Web Push subscriptions live in the owner's personal workspace.
// The push endpoint and encryption keys are stored encrypted at rest.
// Endpoint hashes are globally unique so one browser never stays subscribed to two accounts.
export const pushSubscription = sqliteTable(
  'push_subscription',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    userId: userId(),
    sessionId: text('session_id').references(() => session.id, { onDelete: 'cascade' }),
    endpointHash: text('endpoint_hash').notNull(),
    secret: text('secret').notNull(),
    createdAt: createdAt(),
    lastSentAt: timestamp('last_sent_at'),
    lastError: text('last_error'),
  },
  (t) => [
    uniqueIndex('push_subscription_endpoint').on(t.endpointHash),
    index('push_subscription_user').on(t.workspaceId, t.userId),
  ],
)

export type PushUrgency = 'normal' | 'high'
// Outbox for Web Push deliveries. workspaceId is the workspace the event happened in.
export const pushDelivery = sqliteTable(
  'push_delivery',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => pushSubscription.id, { onDelete: 'cascade' }),
    notificationId: text('notification_id').references(() => notification.id, {
      onDelete: 'cascade',
    }),
    kind: text('kind', { enum: kinds }).notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    url: text('url').notNull(),
    tag: text('tag'),
    renotify: integer('renotify', { mode: 'boolean' }).notNull().default(false),
    urgency: text('urgency', { enum: ['normal', 'high'] })
      .$type<PushUrgency>()
      .notNull()
      .default('normal'),
    dueAt: timestamp('due_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index('pending_push_deliveries').on(t.dueAt),
    index('push_delivery_subscription').on(t.subscriptionId),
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

export const jwks = sqliteTable('jwks', {
  id: text('id').primaryKey(),
  publicKey: text('public_key').notNull(),
  privateKey: text('private_key').notNull(),
  createdAt: timestamp('created_at').notNull(),
  expiresAt: timestamp('expires_at'),
  alg: text('alg'),
  crv: text('crv'),
})

export const oauthClient = sqliteTable(
  'oauth_client',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id').notNull(),
    clientSecret: text('client_secret'),
    clientDiscoveryId: text('client_discovery_id'),
    disabled: integer('disabled', { mode: 'boolean' }),
    skipConsent: integer('skip_consent', { mode: 'boolean' }),
    enableEndSession: integer('enable_end_session', { mode: 'boolean' }),
    subjectType: text('subject_type'),
    scopes: text('scopes'),
    clientCredentialsScopes: text('client_credentials_scopes'),
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at'),
    updatedAt: timestamp('updated_at'),
    name: text('name'),
    uri: text('uri'),
    icon: text('icon'),
    contacts: text('contacts'),
    tos: text('tos'),
    policy: text('policy'),
    softwareId: text('software_id'),
    softwareVersion: text('software_version'),
    softwareStatement: text('software_statement'),
    redirectUris: text('redirect_uris').notNull(),
    postLogoutRedirectUris: text('post_logout_redirect_uris'),
    backchannelLogoutUri: text('backchannel_logout_uri'),
    backchannelLogoutSessionRequired: integer('backchannel_logout_session_required', {
      mode: 'boolean',
    }),
    tokenEndpointAuthMethod: text('token_endpoint_auth_method'),
    applicationType: text('application_type'),
    jwks: text('jwks'),
    jwksUri: text('jwks_uri'),
    grantTypes: text('grant_types'),
    responseTypes: text('response_types'),
    requirePKCE: integer('require_p_k_c_e', { mode: 'boolean' }),
    dpopBoundAccessTokens: integer('dpop_bound_access_tokens', { mode: 'boolean' }),
    referenceId: text('reference_id'),
    metadata: text('metadata'),
  },
  (t) => [uniqueIndex('oauth_client_client_id_unique').on(t.clientId)],
)

export const oauthResource = sqliteTable(
  'oauth_resource',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    name: text('name').notNull(),
    accessTokenTtl: integer('access_token_ttl'),
    refreshTokenTtl: integer('refresh_token_ttl'),
    signingAlgorithm: text('signing_algorithm'),
    signingKeyId: text('signing_key_id'),
    allowedScopes: text('allowed_scopes'),
    customClaims: text('custom_claims'),
    dpopBoundAccessTokensRequired: integer('dpop_bound_access_tokens_required', {
      mode: 'boolean',
    }),
    disabled: integer('disabled', { mode: 'boolean' }),
    createdAt: timestamp('created_at'),
    updatedAt: timestamp('updated_at'),
    policyVersion: integer('policy_version'),
    metadata: text('metadata'),
  },
  (t) => [uniqueIndex('oauth_resource_identifier_unique').on(t.identifier)],
)

export const oauthClientResource = sqliteTable('oauth_client_resource', {
  id: text('id').primaryKey(),
  clientId: text('client_id')
    .notNull()
    .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
  resourceId: text('resource_id')
    .notNull()
    .references(() => oauthResource.identifier, { onDelete: 'cascade' }),
  metadata: text('metadata'),
  createdAt: timestamp('created_at'),
})

export const oauthRefreshToken = sqliteTable(
  'oauth_refresh_token',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    sessionId: text('session_id').references(() => session.id, { onDelete: 'set null' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: text('resources'),
    requestedUserInfoClaims: text('requested_user_info_claims'),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at'),
    revoked: timestamp('revoked'),
    rotatedAt: timestamp('rotated_at'),
    rotationReplayResponse: text('rotation_replay_response'),
    rotationReplayExpiresAt: timestamp('rotation_replay_expires_at'),
    authTime: timestamp('auth_time'),
    confirmation: text('confirmation'),
    scopes: text('scopes').notNull(),
  },
  (t) => [uniqueIndex('oauth_refresh_token_token_unique').on(t.token)],
)

export const oauthAccessToken = sqliteTable(
  'oauth_access_token',
  {
    id: text('id').primaryKey(),
    token: text('token'),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    sessionId: text('session_id').references(() => session.id, { onDelete: 'set null' }),
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: text('resources'),
    requestedUserInfoClaims: text('requested_user_info_claims'),
    refreshId: text('refresh_id').references(() => oauthRefreshToken.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at'),
    revoked: timestamp('revoked'),
    confirmation: text('confirmation'),
    scopes: text('scopes').notNull(),
  },
  (t) => [uniqueIndex('oauth_access_token_token_unique').on(t.token)],
)

export const oauthConsent = sqliteTable('oauth_consent', {
  id: text('id').primaryKey(),
  clientId: text('client_id')
    .notNull()
    .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
  referenceId: text('reference_id'),
  resources: text('resources'),
  requestedUserInfoClaims: text('requested_user_info_claims'),
  scopes: text('scopes').notNull(),
  createdAt: timestamp('created_at'),
  updatedAt: timestamp('updated_at'),
})

export const oauthClientAssertion = sqliteTable('oauth_client_assertion', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
})

export const agentGrant = sqliteTable(
  'agent_grant',
  {
    id: text('id').primaryKey(),
    // Part of the reference inside issued credentials, so it never changes. It does not give
    // access: agentGrantWorkspace lists the workspaces of a grant.
    workspaceId: workspaceId(),
    userId: userId(),
    projectId: text('project_id').references(() => project.id, { onDelete: 'cascade' }),
    source: text('source', { enum: ['mcp', 'api_key'] }).notNull(),
    credentialId: text('credential_id').notNull(),
    name: text('name').notNull(),
    scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp('last_used_at'),
  },
  (t) => [index('grant_user').on(t.workspaceId, t.userId)],
)

export const agentGrantWorkspace = sqliteTable(
  'agent_grant_workspace',
  {
    workspaceId: workspaceId(),
    grantId: text('grant_id')
      .notNull()
      .references(() => agentGrant.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('grant_workspace').on(t.workspaceId, t.grantId),
    index('grant_workspaces').on(t.grantId),
  ],
)

export const apikey = sqliteTable(
  'apikey',
  {
    id: text('id').primaryKey(),
    configId: text('config_id').notNull(),
    name: text('name'),
    start: text('start'),
    referenceId: text('reference_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    prefix: text('prefix'),
    key: text('key').notNull(),
    refillInterval: integer('refill_interval'),
    refillAmount: integer('refill_amount'),
    lastRefillAt: timestamp('last_refill_at'),
    enabled: integer('enabled', { mode: 'boolean' }),
    rateLimitEnabled: integer('rate_limit_enabled', { mode: 'boolean' }),
    rateLimitTimeWindow: integer('rate_limit_time_window'),
    rateLimitMax: integer('rate_limit_max'),
    requestCount: integer('request_count'),
    remaining: integer('remaining'),
    lastRequest: timestamp('last_request'),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
    permissions: text('permissions'),
    metadata: text('metadata'),
  },
  (t) => [uniqueIndex('apikey_key_unique').on(t.key), index('apikey_owner').on(t.referenceId)],
)

export const docWatcher = sqliteTable(
  'doc_watcher',
  {
    workspaceId: workspaceId(),
    docId: text('doc_id')
      .notNull()
      .references(() => doc.id, { onDelete: 'cascade' }),
    userId: userId(),
  },
  (t) => [uniqueIndex('doc_subscriber').on(t.workspaceId, t.docId, t.userId)],
)

export const connector = sqliteTable(
  'connector',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    userId: userId(),
    provider: text('provider', { enum: providers }).notNull(),
    remote: text('remote').notNull(),
    remoteId: text('remote_id').notNull(),
    process: text('process', { enum: processes }),
    identities: text('identities', { mode: 'json' })
      .$type<IdentityMapping[]>()
      .notNull()
      .default([]),
    mapping: text('mapping', { mode: 'json' }).$type<Mapping>().notNull(),
    assignedToMe: integer('assigned_to_me', { mode: 'boolean' }).notNull().default(false),
    intervalMinutes: integer('interval_minutes').notNull(),
    token: text('token'),
    webhookSecret: text('webhook_secret'),
    createdAt: createdAt(),
    lastSyncAt: timestamp('last_sync_at'),
    nextSyncAt: timestamp('next_sync_at'),
    lastError: text('last_error'),
    runId: text('run_id'),
    leaseUntil: timestamp('lease_until'),
  },
  (t) => [
    uniqueIndex('connector_source').on(t.workspaceId, t.projectId, t.provider, t.remoteId),
    index('connector_schedule').on(t.workspaceId, t.nextSyncAt),
  ],
)

export const externalReference = sqliteTable(
  'external_reference',
  {
    workspaceId: workspaceId(),
    connectorId: text('connector_id')
      .notNull()
      .references(() => connector.id, { onDelete: 'restrict' }),
    issueId: issueId(),
    externalId: text('external_id').notNull(),
    number: integer('number').notNull(),
    url: text('url').notNull(),
    state: text('state').notNull(),
    labels: text('labels', { mode: 'json' }).$type<ExternalLabel[]>().notNull(),
    assignees: text('assignees', { mode: 'json' }).$type<string[]>().notNull().default([]),
    sourceDueAt: timestamp('source_due_at'),
    localAssigneeId: text('local_assignee_id').references(() => user.id, { onDelete: 'set null' }),
    localDueAt: timestamp('local_due_at'),
    localDueDate: text('local_due_date'),
    lastSyncAt: timestamp('last_sync_at').notNull(),
    missing: integer('missing', { mode: 'boolean' }).notNull().default(false),
    // The connector no longer selects this item and only follows it because it was imported.
    handedOver: integer('handed_over', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    uniqueIndex('external_source').on(t.workspaceId, t.connectorId, t.externalId),
    uniqueIndex('external_issue').on(t.workspaceId, t.issueId),
  ],
)

export const sketch = sqliteTable(
  'sketch',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references(() => doc.id),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    scene: text('scene').notNull(),
    svg: text('svg').notNull(),
    revision: integer('revision').notNull().default(1),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => user.id),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('project_sketch_name').on(t.workspaceId, t.projectId, t.nameKey)],
)

export const savedView = sqliteTable(
  'saved_view',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    mode: text('mode', { enum: ['board', 'list'] }).notNull(),
    filters: text('filters', { mode: 'json' }).$type<Filters>().notNull(),
  },
  (t) => [index('project_views').on(t.workspaceId, t.projectId, t.userId)],
)

// Shortcuts in one person's sidebar. Deleting the target also removes them.
export const pin = sqliteTable(
  'pin',
  {
    id: text('id').primaryKey(),
    workspaceId: workspaceId(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    viewId: text('view_id').references(() => savedView.id, { onDelete: 'cascade' }),
    docId: text('doc_id').references(() => doc.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    check('pin_target', sql`(${t.viewId} is null) <> (${t.docId} is null)`),
    uniqueIndex('pin_view').on(t.workspaceId, t.userId, t.viewId),
    uniqueIndex('pin_doc').on(t.workspaceId, t.userId, t.docId),
  ],
)
