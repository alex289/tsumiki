import { and, eq, isNull, lte, ne, or, sql } from 'drizzle-orm'
import { delivery, destination, issue, status, organization, user } from '../db/schema'
import { enabled, groupOf, kinds, type Kind, type SharedEvent } from '../../lib/notifications'
import { memberAccess } from '../domain/workspaces'
import { personalId } from '../domain/personal'
import type { Database, Environment } from '../auth/registration'
import { send, post } from '../webhooks/transport'

type Row = typeof delivery.$inferSelect
function prepare(db: Database, env: Environment, row: Row) {
  const { workspaceId, issueId } = row
  const target = db
    .select()
    .from(destination)
    .where(
      and(
        eq(destination.id, row.destinationId),
        or(
          and(eq(destination.workspaceId, workspaceId), ne(destination.scope, 'personal')),
          and(
            eq(destination.scope, 'personal'),
            eq(destination.workspaceId, sql<string>`'personal-' || ${destination.userId}`),
          ),
        ),
      ),
    )
    .get()
  if (!target) return
  let lines = row.lines
  if (target.scope === 'personal') {
    // A member may have lost access or muted this channel while the bundle was pending.
    try {
      memberAccess(db, target.userId, workspaceId)
      memberAccess(db, target.userId, personalId(target.userId))
    } catch {
      return
    }
    const settings =
      db
        .select({ value: user.notificationSettings })
        .from(user)
        .where(eq(user.id, target.userId))
        .get()?.value ?? null
    lines = lines.filter((line) =>
      line.events.some(
        (e) => kinds.includes(e as Kind) && enabled(settings, target.channel, groupOf(e as Kind)),
      ),
    )
  } else
    lines = lines.filter((line) =>
      line.events.some((e) => target.events.includes(e as SharedEvent)),
    )
  if (!lines.length) return
  const item = issueId
    ? db
        .select({
          key: issue.key,
          title: issue.title,
          projectId: issue.projectId,
          color: status.color,
        })
        .from(issue)
        .leftJoin(status, and(eq(status.workspaceId, workspaceId), eq(status.id, issue.statusId)))
        .where(and(eq(issue.workspaceId, workspaceId), eq(issue.id, issueId)))
        .get()
    : undefined
  if (target.scope === 'project' && target.projectId !== item?.projectId) return
  const subject =
    item && issueId
      ? {
          title: (item.key ? item.key + ' · ' : '') + item.title,
          path: item.projectId
            ? '/issues?' + new URLSearchParams({ project: item.projectId, issue: issueId })
            : '/todos?' + new URLSearchParams({ todo: issueId }),
        }
      : row.subject
  if (!subject) return
  const message = {
    title: subject.title,
    url: new URL(subject.path, env.TSUMIKI_URL).href,
    color: parseInt(item?.color?.slice(1) ?? '5b5bd6', 16),
    description: lines.map((l) => l.text).join('\n'),
  }
  return { target, message }
}

export async function flushDeliveries(
  db: Database,
  env: Environment,
  now = new Date(),
  transport = post,
) {
  for (const { workspaceId } of db
    .select({ workspaceId: organization.id })
    .from(organization)
    .all()) {
    const pending = and(
      eq(delivery.workspaceId, workspaceId),
      isNull(delivery.failedAt),
      isNull(delivery.sentAt),
      lte(delivery.dueAt, now),
    )
    const batch = db
      .select({ id: delivery.id })
      .from(delivery)
      .where(pending)
      .orderBy(delivery.dueAt)
      .limit(50)
      .all()
    for (const { id } of batch) {
      const match = and(eq(delivery.workspaceId, workspaceId), eq(delivery.id, id))
      // Claim before performing I/O. A restart releases the lease after one minute.
      const row = db
        .update(delivery)
        .set({ attempts: sql`${delivery.attempts}+1`, dueAt: new Date(now.getTime() + 60000) })
        .where(and(pending, match))
        .returning()
        .get()
      if (!row) continue
      const prepared = prepare(db, env, row)
      if (!prepared) {
        db.delete(delivery).where(match).run()
        continue
      }
      const { target, message } = prepared
      let failed = false
      try {
        await send(env, target, message, transport)
      } catch {
        failed = true
      }
      db.transaction((tx) => {
        tx.update(destination)
          .set(failed ? { lastError: 'Delivery failed' } : { lastSentAt: now, lastError: null })
          .where(
            and(eq(destination.workspaceId, target.workspaceId), eq(destination.id, target.id)),
          )
          .run()
        if (failed && row.attempts < 4)
          tx.update(delivery)
            .set({ dueAt: new Date(now.getTime() + 60000 * 2 ** (row.attempts - 1)) })
            .where(match)
            .run()
        else tx.delete(delivery).where(match).run()
      })
    }
  }
}

export function startDeliveryWorker(db: Database, env: Environment) {
  let running = false
  async function tick() {
    if (running) return
    running = true
    try {
      await flushDeliveries(db, env)
    } catch {
      console.error('Webhook queue unavailable. Retrying shortly.')
    } finally {
      running = false
    }
  }
  void tick()
  const timer = setInterval(tick, 5000)
  timer.unref()
  return () => clearInterval(timer)
}
