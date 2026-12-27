import { and, eq } from 'drizzle-orm'
import { destination, pushSubscription, user } from '../db/schema'
import type { NotificationSettings, Channel } from '../../lib/notifications'
import { access, memberAccess, type Context } from './workspaces'
import { personalId } from './personal'

export async function notificationPreferences(
  ctx: Context,
  workspaceId: string,
  settings?: NotificationSettings,
) {
  const { actor } = await access(ctx, workspaceId)
  const { db } = ctx
  const personal = personalId(actor)
  memberAccess(db, actor, personal)
  const configured: Channel[] = ['inbox']
  if (
    db
      .select({ id: pushSubscription.id })
      .from(pushSubscription)
      .where(and(eq(pushSubscription.workspaceId, personal), eq(pushSubscription.userId, actor)))
      .get()
  )
    configured.push('browser')
  for (const { channel } of db
    .selectDistinct({ channel: destination.channel })
    .from(destination)
    .where(
      and(
        eq(destination.workspaceId, personal),
        eq(destination.scope, 'personal'),
        eq(destination.userId, actor),
      ),
    )
    .all())
    configured.push(channel)
  if (settings)
    db.update(user).set({ notificationSettings: settings }).where(eq(user.id, actor)).run()
  const row = db
    .select({ settings: user.notificationSettings })
    .from(user)
    .where(eq(user.id, actor))
    .get()!
  return { settings: row.settings ?? {}, configured }
}
