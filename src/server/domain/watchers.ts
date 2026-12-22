import { notify, shareEvent, sharedCategories, summarize, who } from './notify'
import type { Kind } from '../../lib/notifications'
import type { Origin } from './activity'
import { and, eq } from 'drizzle-orm'
import {
  issue,
  comment,
  status,
  watcher,
  member,
  user,
  activity,
  docWatcher,
  type ChangeSet,
} from '../db/schema'
import type { Tx } from './issues'

type Event = {
  workspaceId: string
  actorId: string
  source: Origin['source']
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
  const people = members(tx, workspaceId)
  const categories = sharedCategories(tx, event)
  const summary = summarize(tx, event)
  if (summary)
    shareEvent(tx, {
      workspaceId,
      issueId,
      projectId: item.projectId,
      categories,
      text: who(tx, actorId, clientName) + ' ' + summary,
      at: createdAt,
    })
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
    const mention = newMention(people, person, text, old)
    if (mention) subscribers.add(userId)
    if (subscribers.has(userId) && !watching.has(userId)) {
      tx.insert(watcher).values({ workspaceId, issueId, userId }).run()
      watching.add(userId)
    }

    const events: Kind[] = []
    if (userId !== actorId) {
      if (mention) events.push('mention')
      if (after.assigneeId === userId) events.push('assigned')
    }
    if (
      categories.includes('agent') &&
      summary &&
      (item.createdBy === userId || item.assigneeId === userId)
    )
      events.push('agent')
    if (watching.has(userId) && userId !== actorId) {
      if (action === 'comment') events.push('comment')
      if (changed) events.push('status')
    }
    if (!events.length) continue
    const [kind, ...related] = events
    const describe = (kind: Kind) =>
      kind === 'status'
        ? (state ?? (item.completedAt ? 'Completed' : 'Open'))
        : kind === 'agent'
          ? summary
          : kind === 'assigned'
            ? null
            : text.trim().slice(0, 200)
    notify(tx, {
      workspaceId,
      userId,
      actorId,
      issueId,
      kind,
      related,
      describe,
      clientName,
      createdAt,
    })
  }
}

function members(tx: Tx, workspaceId: string) {
  return tx
    .select({ id: user.id, name: user.name, email: user.email })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, workspaceId))
    .all()
}
type Members = ReturnType<typeof members>
function newMention(people: Members, person: Members[number], text: string, old: string) {
  const unique =
    people.filter((p) => p.name.toLowerCase() === person.name.toLowerCase()).length === 1
  const tagged = (s: string) =>
    s.includes('@') && (mentions(s, person.email) || (unique && mentions(s, person.name)))
  return tagged(text) && !tagged(old)
}
export function notifyDoc(
  tx: Tx,
  workspaceId: string,
  projectId: string,
  docId: string,
  title: string,
  body: string,
  previous: string | undefined,
  actorId: string,
  origin: Origin,
  createdAt: Date,
) {
  const people = members(tx, workspaceId)
  const creator =
    previous === undefined
      ? actorId
      : tx
          .select({ id: activity.actorId })
          .from(activity)
          .where(
            and(
              eq(activity.workspaceId, workspaceId),
              eq(activity.entityId, docId),
              eq(activity.action, 'create_doc'),
            ),
          )
          .get()?.id
  const agent = origin.source === 'mcp' || origin.source === 'api_key'
  for (const person of people) {
    const userId = person.id
    const mention = newMention(people, person, body, previous ?? '')
    if (mention || userId === creator)
      tx.insert(docWatcher).values({ workspaceId, userId, docId }).onConflictDoNothing().run()
    const changedByAgent = agent && userId === creator
    const tagged = mention && userId !== actorId
    if (!tagged && !changedByAgent) continue
    notify(tx, {
      workspaceId,
      userId,
      actorId,
      docId,
      kind: tagged ? 'mention' : 'agent',
      related: tagged && changedByAgent ? ['agent'] : [],
      clientName: agent ? origin.clientName : null,
      describe: (kind) =>
        kind === 'mention'
          ? body.trim().slice(0, 200)
          : previous === undefined
            ? 'created the document'
            : 'edited the document',
      createdAt,
      subject: { title, path: '/docs?' + new URLSearchParams({ project: projectId, doc: docId }) },
    })
  }
}
