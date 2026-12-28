import { personalId } from './personal'
import { randomUUID } from 'node:crypto'
import { and, eq, gt, inArray, isNull } from 'drizzle-orm'
import {
  bundled,
  destinationChannels,
  enabled,
  type Channel,
  type Kind,
  type NotificationSettings,
  type SharedEvent,
} from '../../lib/notifications'
import {
  delivery,
  destination,
  doc,
  issue,
  member,
  pushDelivery,
  pushSubscription,
  status,
  user,
  notification,
  type ChangeSet,
  type DeliverySubject,
  type PushUrgency,
} from '../db/schema'
import { isPushInFlight } from '../jobs/push'
import { sanitizePushText, truncateUtf8 } from '../webhooks/web-push'
import type { Tx } from './issues'

const bundleWindow = 3 * 60 * 1000

export type Notice = {
  workspaceId: string
  userId: string
  kind: Kind
  related?: Kind[]
  createdAt: Date
  issueId?: string | null
  docId?: string | null
  invitationId?: string | null
  actorId?: string | null
  description?: string | null
  // Text for each event when several apply. Muting one may leave another as the headline.
  describe?: (kind: Kind) => string | null
  clientName?: string | null
  deliveryKey?: string | null
  // Shown by external channels for events without an issue.
  subject?: DeliverySubject
}

function name(tx: Tx, id?: string | null) {
  if (!id) return 'Someone'
  return tx.select({ name: user.name }).from(user).where(eq(user.id, id)).get()?.name ?? 'Someone'
}
export function who(tx: Tx, actorId?: string | null, clientName?: string | null) {
  return name(tx, actorId) + (clientName ? ' via ' + clientName : '')
}
const detailOf = (n: Notice, kind: Kind) => (n.describe ? n.describe(kind) : n.description) ?? null
function line(tx: Tx, n: Notice) {
  const actor = who(tx, n.actorId, n.clientName)
  const detail = n.description ? ': ' + n.description : ''
  switch (n.kind) {
    case 'reminder':
      return 'Reminder'
    case 'overdue':
      return 'Overdue'
    case 'snooze':
      return 'Snooze ended'
    case 'assigned':
      return actor + ' assigned you'
    case 'mention':
      return actor + ' mentioned you' + detail
    case 'comment':
      return actor + ' commented' + detail
    case 'status':
      return actor + ' changed the status to ' + n.description
    case 'agent':
      return actor + ' ' + n.description
    case 'invitation':
      return actor + ' invited you to ' + n.description
  }
}

// Records one notification for one recipient and queues it for their personal channels.
// Returns false when the delivery key was already used.
export function notify(tx: Tx, n: Notice) {
  const recipient = tx
    .select({ settings: user.notificationSettings })
    .from(user)
    .innerJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, n.workspaceId)))
    .where(eq(user.id, n.userId))
    .get()
  if (!recipient) return false
  const { settings } = recipient
  const group = n.kind
  const events = [n.kind, ...(n.related ?? [])]
  const selected = (channel: Channel) => events.filter((kind) => enabled(settings, channel, kind))
  const included = selected('inbox')
  const browser = selected('browser')
  const inbox = included.length > 0
  const bundles = !!n.issueId && bundled.includes(n.kind)
  const { subject, related: _related, describe: _describe, ...values } = n
  const headline = included[0] ?? browser[0] ?? n.kind
  const open =
    inbox && bundles
      ? tx
          .select()
          .from(notification)
          .where(
            and(
              eq(notification.workspaceId, n.workspaceId),
              eq(notification.userId, n.userId),
              eq(notification.issueId, n.issueId!),

              eq(notification.inbox, true),
              isNull(notification.readAt),
              gt(notification.windowStart, new Date(n.createdAt.getTime() - bundleWindow)),
            ),
          )
          .get()
      : undefined
  let noticeId: string | null = null
  if (open) {
    noticeId = open.id
    tx.update(notification)
      .set({
        count: open.count + 1,
        included: [...new Set([...(open.included ?? [open.kind]), ...included])],
        kind: headline,
        description: detailOf(n, headline),
        actorId: n.actorId ?? null,
        clientName: n.clientName ?? null,
        createdAt: n.createdAt,
      })
      .where(and(eq(notification.workspaceId, n.workspaceId), eq(notification.id, open.id)))
      .run()
  } else {
    noticeId = randomUUID()
    const result = tx
      .insert(notification)
      .values({
        ...values,
        included: inbox ? included : browser,
        kind: headline,
        description: detailOf(n, headline),
        id: noticeId,
        inbox,
        windowStart: bundles ? n.createdAt : null,
      })
      .onConflictDoNothing()
      .run()
    if (!result.changes) return false
  }
  // When inbox and browser select disjoint kinds from one multi-kind event, store a hidden row
  // for browser delivery without altering the inbox row's kind or included list.
  if (inbox && browser.length > 0 && !enabled(settings, 'browser', headline)) {
    const browserKind = browser[0]
    noticeId = randomUUID()
    tx.insert(notification)
      .values({
        ...values,
        deliveryKey: null,
        included: browser,
        kind: browserKind,
        description: detailOf(n, browserKind),
        id: noticeId,
        inbox: false,
        windowStart: null,
      })
      .run()
  }
  if (browser.length > 0) enqueuePush(tx, noticeId, n, browser, settings)
  const channels = destinationChannels.filter((c) => selected(c).length)
  if (!channels.length) return true
  const targets = tx
    .select({ id: destination.id, channel: destination.channel })
    .from(destination)
    .where(
      and(
        eq(destination.workspaceId, personalId(n.userId)),
        eq(destination.userId, n.userId),
        eq(destination.scope, 'personal'),
        inArray(destination.channel, channels),
      ),
    )
    .all()
  for (const target of targets) {
    const events = selected(target.channel)
    const text = line(tx, { ...n, kind: events[0], description: detailOf(n, events[0]) })
    enqueue(tx, {
      destinationId: target.id,
      workspaceId: n.workspaceId,
      issueId: n.issueId,
      subject,
      text,
      events,
      at: n.createdAt,
      immediate:
        group === 'reminder' ||
        group === 'overdue' ||
        group === 'snooze' ||
        group === 'invitation' ||
        !n.issueId,
    })
  }
  return true
}

type Queued = {
  destinationId: string
  workspaceId: string
  issueId?: string | null
  subject?: DeliverySubject
  text: string
  events: (Kind | SharedEvent)[]
  at: Date
  immediate?: boolean
}
// Bundles lines for the same destination and issue until the window closes.
function enqueue(tx: Tx, item: Queued) {
  const entry = { events: item.events, text: item.text, at: item.at.toISOString() }
  if (item.issueId && !item.immediate) {
    const open = tx
      .select()
      .from(delivery)
      .where(
        and(
          eq(delivery.workspaceId, item.workspaceId),
          eq(delivery.destinationId, item.destinationId),
          eq(delivery.issueId, item.issueId),
          eq(delivery.attempts, 0),
          isNull(delivery.sentAt),
          isNull(delivery.failedAt),
          gt(delivery.dueAt, item.at),
        ),
      )
      .get()
    if (open) {
      tx.update(delivery)
        .set({ lines: [...open.lines, entry] })
        .where(and(eq(delivery.workspaceId, item.workspaceId), eq(delivery.id, open.id)))
        .run()
      return
    }
  }
  tx.insert(delivery)
    .values({
      id: randomUUID(),
      workspaceId: item.workspaceId,
      destinationId: item.destinationId,
      issueId: item.issueId,
      subject: item.subject,
      lines: [entry],
      dueAt: item.immediate ? item.at : new Date(item.at.getTime() + bundleWindow),
      createdAt: item.at,
    })
    .run()
}

const pushPriority: Record<Kind, number> = {
  status: 0,
  comment: 1,
  agent: 2,
  assigned: 3,
  mention: 4,
  invitation: 5,
  snooze: 6,
  overdue: 7,
  reminder: 8,
}

const renotifyKinds = new Set<Kind>([
  'reminder',
  'overdue',
  'snooze',
  'invitation',
  'mention',
  'assigned',
])

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function safeRelativePath(value: string): string {
  if (!value.startsWith('/') || value.includes('\\') || hasControlChar(value)) return '/inbox'
  const origin = 'https://tsumiki.local'
  const parsed = URL.parse(value, origin)
  if (!parsed || parsed.origin !== origin) return '/inbox'
  const resolved = parsed.pathname + parsed.search + parsed.hash
  if (!resolved.startsWith('/') || resolved.startsWith('//')) return '/inbox'
  return resolved
}

function enqueuePush(
  tx: Tx,
  notificationId: string | null,
  n: Notice,
  kinds: Kind[],
  settings: NotificationSettings | null,
) {
  const subs = tx
    .select({ id: pushSubscription.id })
    .from(pushSubscription)
    .where(
      and(
        eq(pushSubscription.workspaceId, personalId(n.userId)),
        eq(pushSubscription.userId, n.userId),
      ),
    )
    .all()
  if (!subs.length) return
  // Pick the highest-priority enabled kind from a multi-kind event.
  const kind = [...kinds].sort((a, b) => pushPriority[b] - pushPriority[a])[0]
  const detail = detailOf(n, kind)
  const body = truncateUtf8(sanitizePushText(line(tx, { ...n, kind, description: detail })), 800)
  const item = n.issueId
    ? tx
        .select({ key: issue.key, title: issue.title, projectId: issue.projectId })
        .from(issue)
        .where(and(eq(issue.workspaceId, n.workspaceId), eq(issue.id, n.issueId)))
        .get()
    : undefined
  const docRow =
    !item && n.docId
      ? tx
          .select({ title: doc.title, projectId: doc.projectId })
          .from(doc)
          .where(and(eq(doc.workspaceId, n.workspaceId), eq(doc.id, n.docId)))
          .get()
      : undefined

  let title = 'Tsumiki'
  let url = '/inbox'
  if (kind === 'invitation') {
    title = 'Workspace invitation'
  } else if (item && n.issueId) {
    title = item.key ? item.key + ' · ' + item.title : item.title
    url = item.projectId
      ? '/issues?' +
        new URLSearchParams({
          project: item.projectId,
          issue: n.issueId,
          workspace: n.workspaceId,
        })
      : '/?' + new URLSearchParams({ todo: n.issueId, workspace: n.workspaceId })
  } else if (docRow && n.docId) {
    title = docRow.title
    url =
      '/docs?' +
      new URLSearchParams({ project: docRow.projectId, doc: n.docId, workspace: n.workspaceId })
  } else if (n.subject) {
    title = n.subject.title
    url = safeRelativePath(n.subject.path)
  }
  title = truncateUtf8(sanitizePushText(title) || 'Tsumiki', 200)

  // Keep reminders, overdue alerts and invitations separate from general issue update tags
  // so comments or status changes never overwrite them.
  let tag: string | null
  if (kind === 'reminder') tag = 'reminder:' + (n.issueId ?? notificationId ?? randomUUID())
  else if (kind === 'overdue') tag = 'overdue:' + (n.issueId ?? notificationId ?? randomUUID())
  else if (kind === 'snooze') tag = 'snooze:' + (n.issueId ?? notificationId ?? randomUUID())
  else if (kind === 'invitation') tag = 'invitation:' + (notificationId ?? randomUUID())
  else if (n.issueId) tag = 'issue:' + n.issueId
  else if (n.docId) tag = 'doc:' + n.docId
  else tag = notificationId

  const urgency: PushUrgency =
    kind === 'reminder' || kind === 'overdue' || kind === 'snooze' ? 'high' : 'normal'
  const renotify = renotifyKinds.has(kind)
  for (const sub of subs) {
    const existingRows = tag
      ? tx
          .select({
            row: pushDelivery,
            readAt: notification.readAt,
          })
          .from(pushDelivery)
          .leftJoin(
            notification,
            and(
              eq(notification.workspaceId, pushDelivery.workspaceId),
              eq(notification.userId, n.userId),
              eq(notification.id, pushDelivery.notificationId),
            ),
          )
          .where(
            and(
              eq(pushDelivery.workspaceId, n.workspaceId),
              eq(pushDelivery.subscriptionId, sub.id),
              eq(pushDelivery.tag, tag),
            ),
          )
          .all()
          // Leave rows currently in-flight over HTTP alone so they aren't duplicated or dropped (L-2).
          .filter(({ row }) => !isPushInFlight(row.id))
      : []

    // Merge priority across unsent and retrying rows before removing stale retries,
    // ignoring rows whose notification was already read or whose kind is now muted (L-1).
    let winner = {
      notificationId,
      kind,
      title,
      body,
      url,
      urgency,
      renotify,
    }
    for (const { row, readAt } of existingRows) {
      if (readAt || !enabled(settings, 'browser', row.kind)) continue
      const mergedUrgency: PushUrgency =
        winner.urgency === 'high' || row.urgency === 'high' ? 'high' : 'normal'
      const mergedRenotify = winner.renotify || row.renotify
      if (pushPriority[row.kind] > pushPriority[winner.kind]) {
        winner = {
          notificationId: row.notificationId,
          kind: row.kind,
          title: row.title,
          body: row.body,
          url: row.url,
          urgency: mergedUrgency,
          renotify: mergedRenotify,
        }
      } else {
        winner = { ...winner, urgency: mergedUrgency, renotify: mergedRenotify }
      }
    }

    const retryingIds = existingRows.filter(({ row }) => row.attempts > 0).map(({ row }) => row.id)
    if (retryingIds.length) {
      tx.delete(pushDelivery)
        .where(
          and(eq(pushDelivery.workspaceId, n.workspaceId), inArray(pushDelivery.id, retryingIds)),
        )
        .run()
    }
    const pending = existingRows.find(({ row }) => row.attempts === 0)?.row
    if (pending) {
      tx.update(pushDelivery)
        .set({
          notificationId: winner.notificationId,
          kind: winner.kind,
          title: winner.title,
          body: winner.body,
          url: winner.url,
          urgency: winner.urgency,
          renotify: winner.renotify,
          dueAt: n.createdAt,
        })
        .where(and(eq(pushDelivery.workspaceId, n.workspaceId), eq(pushDelivery.id, pending.id)))
        .run()
    } else {
      tx.insert(pushDelivery)
        .values({
          id: randomUUID(),
          workspaceId: n.workspaceId,
          subscriptionId: sub.id,
          notificationId: winner.notificationId,
          kind: winner.kind,
          title: winner.title,
          body: winner.body,
          url: winner.url,
          tag,
          renotify: winner.renotify,
          urgency: winner.urgency,
          dueAt: n.createdAt,
          createdAt: n.createdAt,
        })
        .run()
    }
  }
}

type Change = {
  workspaceId: string
  action: string
  before: ChangeSet
  after: ChangeSet
}
function statusOf(tx: Tx, workspaceId: string, id: unknown) {
  if (typeof id !== 'string') return undefined
  return tx
    .select()
    .from(status)
    .where(and(eq(status.workspaceId, workspaceId), eq(status.id, id)))
    .get()
}
const excerpt = (text: unknown) =>
  String(text ?? '')
    .trim()
    .slice(0, 200)
// Describes an issue change in a few words for agents' notifications and channels.
export function summarize(tx: Tx, { workspaceId, action, before, after }: Change) {
  if (action === 'issue') return 'created the issue'
  if (action === 'todo') return 'created the todo'
  if (action === 'moveTodo') return 'moved the todo into a project'
  if (action === 'comment') return 'commented: ' + excerpt(after.body)
  if ('statusId' in after) {
    const from = statusOf(tx, workspaceId, before.statusId)?.name ?? 'none'
    return (
      'moved from ' + from + ' to ' + (statusOf(tx, workspaceId, after.statusId)?.name ?? 'none')
    )
  }
  if ('completedAt' in after) return after.completedAt ? 'completed the todo' : 'reopened the todo'
  if ('assigneeId' in after)
    return after.assigneeId
      ? 'assigned it to ' + name(tx, String(after.assigneeId))
      : 'removed the assignee'
  if ('title' in after) return 'renamed it to “' + after.title + '”'
  if ('priority' in after) return 'changed the priority to ' + after.priority
  if ('dueDate' in after || 'dueAt' in after) return 'changed the due date'
  if ('snooze' in after)
    return after.snooze === 'indefinite'
      ? 'snoozed it indefinitely'
      : after.snooze
        ? 'snoozed it'
        : 'unsnoozed it'
  if ('labelIds' in after) return 'changed the labels'
  if ('effort' in after) return 'changed the effort to ' + (after.effort ?? 'none')
  if ('body' in after) return 'edited the description'
  return null
}

export function sharedCategories(tx: Tx, change: Change & { source: string }): SharedEvent[] {
  const { action, after, workspaceId, source } = change
  const result: SharedEvent[] = []
  if (action === 'issue' || action === 'todo') result.push('created')
  if (action === 'comment') result.push('comment')
  if (action !== 'issue' && 'statusId' in after) {
    result.push('status')
    if (statusOf(tx, workspaceId, after.statusId)?.category === 'Done') result.push('done')
  }
  if (action !== 'todo' && after.completedAt) result.push('done')
  if (source === 'mcp' || source === 'api_key') result.push('agent')
  return result
}

// Queues an issue event for workspace and project destinations whose filter matches.
export function shareEvent(
  tx: Tx,
  event: {
    workspaceId: string
    issueId: string
    projectId: string | null
    categories: SharedEvent[]
    text: string
    at: Date
  },
) {
  if (!event.categories.length) return
  const targets = tx
    .select()
    .from(destination)
    .where(
      and(
        eq(destination.workspaceId, event.workspaceId),
        inArray(destination.scope, ['workspace', 'project']),
      ),
    )
    .all()
  for (const target of targets) {
    if (target.scope === 'project' && target.projectId !== event.projectId) continue
    if (!target.events.some((e) => event.categories.includes(e))) continue
    enqueue(tx, { ...event, events: event.categories, destinationId: target.id })
  }
}
