import { seal } from '../secrets'
import { randomUUID } from 'node:crypto'
import { and, eq, or, ne } from 'drizzle-orm'
import { type DestinationCommand, isDiscordWebhook } from '../../lib/notifications'
import { destination } from '../db/schema'
import { resolveWebhook, send, post, type SignalSecret } from '../webhooks/transport'
import { access, memberAccess, WorkspaceError, type Context } from './workspaces'
import { checkProject } from './grants'
import { personalId } from './personal'

export async function destinations(ctx: Context, input: DestinationCommand, transport = post) {
  const { db, env } = ctx
  const { actor, workspaceId, canManage } = await access(ctx, input.workspaceId)
  const personal = personalId(actor)
  memberAccess(db, actor, personal)
  const own = and(
    eq(destination.workspaceId, personal),
    eq(destination.scope, 'personal'),
    eq(destination.userId, actor),
  )
  const shared = and(eq(destination.workspaceId, workspaceId), ne(destination.scope, 'personal'))
  const scope = canManage ? or(shared, own) : own
  if (input.action === 'create') {
    const { channel, projectId, name, events, url, signal } = input
    if (input.scope !== 'personal' && !canManage)
      throw new WorkspaceError('Only owners and admins can manage shared destinations.')
    if ((input.scope === 'project') !== !!projectId) throw new WorkspaceError('Select a project.')
    checkProject(db, workspaceId, projectId)
    if (channel === 'discord' && !isDiscordWebhook(url))
      throw new WorkspaceError('Use a Discord webhook URL.')
    if ((channel === 'signal') !== !!signal)
      throw new WorkspaceError('Enter a sender and a recipient for Signal.')
    if (channel !== 'discord') {
      try {
        await resolveWebhook(new URL(url), env.TSUMIKI_WEBHOOK_HOSTS)
      } catch {
        throw new WorkspaceError(
          'Use public HTTPS or a host allowed by the instance administrator.',
        )
      }
      // DNS resolution is asynchronous. Check membership again before inserting.
      const current = await access(ctx, workspaceId)
      if (current.actor !== actor || (input.scope !== 'personal' && !current.canManage))
        throw new WorkspaceError('Permission denied.')
    }
    const secret = signal ? JSON.stringify({ url, ...signal } satisfies SignalSecret) : url
    const binding = {
      id: randomUUID(),
      workspaceId: input.scope === 'personal' ? personal : workspaceId,
      channel,
    }
    db.insert(destination)
      .values({
        ...binding,
        userId: actor,
        scope: input.scope,
        projectId,
        name,
        events: input.scope === 'personal' ? [] : [...new Set(events)],
        hint: new URL(url).hostname,
        secret: seal(env, binding, secret),
        createdAt: new Date(),
      })
      .run()
  } else if (input.action !== 'list') {
    const match = and(scope, eq(destination.id, input.id))
    const target = db.select().from(destination).where(match).get()
    if (!target) throw new WorkspaceError('Destination unavailable.')
    if (input.action === 'remove') db.delete(destination).where(match).run()
    else if (input.action === 'update') {
      db.update(destination)
        .set({
          name: input.name ?? target.name,
          events: target.scope === 'personal' ? [] : (input.events ?? target.events),
        })
        .where(match)
        .run()
    } else {
      try {
        await send(
          env,
          target,
          {
            title: 'Tsumiki',
            description: 'Test notification for ' + target.name,
            url: new URL('/settings/integrations', env.TSUMIKI_URL).href,
            color: 0x5b5bd6,
          },
          transport,
        )
      } catch {
        throw new WorkspaceError(
          target.channel === 'signal'
            ? 'Test delivery failed. Check the gateway, the phone numbers and server settings.'
            : 'Test delivery failed. Check the webhook URL and server settings.',
        )
      }
      db.update(destination).set({ lastSentAt: new Date(), lastError: null }).where(match).run()
    }
  }
  return db
    .select({
      id: destination.id,
      name: destination.name,
      scope: destination.scope,
      channel: destination.channel,
      projectId: destination.projectId,
      events: destination.events,
      hint: destination.hint,
      lastSentAt: destination.lastSentAt,
      lastError: destination.lastError,
    })
    .from(destination)
    .where(scope)
    .orderBy(destination.createdAt)
    .all()
}
