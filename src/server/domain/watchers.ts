import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import {
  issue,
  comment,
  status,
  watcher,
  member,
  user,
  notification,
  type ChangeSet,
} from '../db/schema'
import type { Tx } from './issues'

type Event = {
  workspaceId: string
  actorId: string
  action: string
  before: ChangeSet
  after: ChangeSet
  clientName?: string
  createdAt: Date
}
function mentions(text: string, handle: string) {
  const escaped = handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('(?:^|[^\\p{L}\\p{N}_])@' + escaped + '(?![\\p{L}\\p{N}_@-])', 'iu').test(text)
}
export function notifyWatchers(tx: Tx, issueId: string, event: Event) {
  const { workspaceId, actorId, action, after, before, clientName, createdAt } = event
  const item = tx
    .select()
    .from(issue)
    .where(and(eq(issue.workspaceId, workspaceId), eq(issue.id, issueId)))
    .get()
  if (!item) return
  const people = tx
    .select({ id: user.id, name: user.name, email: user.email })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, workspaceId))
    .all()
  const watching = new Set(
    tx
      .select()
      .from(watcher)
      .where(and(eq(watcher.workspaceId, workspaceId), eq(watcher.issueId, issueId)))
      .all()
      .map((row) => row.userId),
  )
  const subscribers = new Set([item.createdBy, item.assigneeId])
  // Include comments written before watchers were introduced.
  if (!watching.size)
    for (const row of tx
      .select({ id: comment.authorId })
      .from(comment)
      .where(and(eq(comment.workspaceId, workspaceId), eq(comment.issueId, issueId)))
      .all())
      subscribers.add(row.id)
  if (action === 'comment') subscribers.add(actorId)
  const created = action === 'issue' || action === 'todo'
  const changed = !created && ('statusId' in after || 'completedAt' in after)
  const state =
    changed && item.statusId
      ? tx
          .select()
          .from(status)
          .where(and(eq(status.workspaceId, workspaceId), eq(status.id, item.statusId)))
          .get()?.name
      : undefined
  const text = [after.title, after.body].join(' ')
  const old = [before.title, before.body].join(' ')
  for (const person of people) {
    const userId = person.id
    const unique =
      people.filter((p) => p.name.toLowerCase() === person.name.toLowerCase()).length === 1
    const tagged = (s: string) =>
      s.includes('@') && (mentions(s, person.email) || (unique && mentions(s, person.name)))
    const mention = tagged(text) && !tagged(old)
    if (mention) subscribers.add(userId)
    if (subscribers.has(userId) && !watching.has(userId)) {
      tx.insert(watcher).values({ workspaceId, issueId, userId }).run()
      watching.add(userId)
    }
    if (userId === actorId) continue
    const kind = mention
      ? 'mention'
      : after.assigneeId === userId
        ? 'assigned'
        : watching.has(userId) && action === 'comment'
          ? 'comment'
          : watching.has(userId) && changed
            ? 'status'
            : null
    if (!kind) continue
    const description =
      kind === 'status'
        ? (state ?? (item.completedAt ? 'Completed' : 'Open'))
        : kind === 'mention' || kind === 'comment'
          ? text.trim().slice(0, 200)
          : null
    tx.insert(notification)
      .values({
        id: randomUUID(),
        workspaceId,
        userId,
        actorId,
        issueId,
        kind,
        description,
        clientName,
        createdAt,
      })
      .run()
  }
}
