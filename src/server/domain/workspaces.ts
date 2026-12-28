import { notify } from './notify'
import { publishChange } from './events'
import { personalId } from './personal'
import { notification } from '../db/schema'
import { reschedule } from './reminders'
import { cancelInvitations, removeMember } from './membership'
import { randomUUID } from 'node:crypto'
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm'
import type { WorkspaceAction } from '../../lib/workspace'
import type { Auth } from '../auth'
import { registrationPolicy, type Database, type Environment } from '../auth/registration'
import { file, instanceSettings, invitation, member, organization, user } from '../db/schema'

type Session = Auth['$Infer']['Session']
export type Context = { auth: Auth; db: Database; env: Environment; headers: Headers }

export class WorkspaceError extends Error {}

export function currentSession(auth: Auth, headers: Headers) {
  return auth.api.getSession({ headers, query: { disableRefresh: true } })
}

function membership(userId: string) {
  return and(
    eq(member.userId, userId),
    or(isNull(organization.personalOwnerId), eq(organization.personalOwnerId, userId)),
  )
}

// The supplied workspace ID guards against edits from a stale browser tab.
// The session and a fresh membership check determine actual access.
export function requireWorkspace(db: Database, session: Session, expected?: string) {
  const workspaceId = session.session.activeOrganizationId
  if (!workspaceId || (expected && expected !== workspaceId))
    throw new WorkspaceError('Switch workspaces and try again.')
  return memberWorkspace(db, session.user.id, workspaceId)
}
function memberWorkspace(db: Database, actor: string, workspaceId: string) {
  const active = db
    .select({
      id: organization.id,
      name: organization.name,
      personalOwnerId: organization.personalOwnerId,
      role: member.role,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(and(membership(actor), eq(member.organizationId, workspaceId)))
    .get()
  if (!active) throw new WorkspaceError('Workspace access denied.')
  return active
}

export function accessibleIds(db: Database, userId: string) {
  return db
    .select({ id: organization.id })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(membership(userId))
    .all()
    .map((row) => row.id)
}

export async function accountView({ auth, db, env, headers }: Context) {
  const session = await currentSession(auth, headers)
  const policy = registrationPolicy(db, env)
  if (!session) return { policy, account: null }
  const { id, name, email, image, timeZone, instanceAdmin } = session.user
  const active = requireWorkspace(db, session)
  const { calendarEnabled, theme, ...defaults } = db
    .select({
      calendarEnabled: sql<boolean>`${user.calendarHash} is not null`.mapWith(Boolean),
      theme: user.theme,
      timedMinutes: user.timedMinutes,
      allDayTime: user.allDayTime,
    })
    .from(user)
    .where(eq(user.id, id))
    .get()!
  const workspaces = db
    .select({
      id: organization.id,
      name: organization.name,
      personalOwnerId: organization.personalOwnerId,
      count: sql`(select count(*) from member m where m.workspace_id = ${organization.id})`.mapWith(
        Number,
      ),
      icon: file.id,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .leftJoin(
      file,
      and(eq(file.workspaceId, organization.id), isNull(file.projectId), eq(file.kind, 'icon')),
    )
    .where(membership(id))
    .orderBy(organization.createdAt)
    .all()
  const members = db
    .select({
      id: member.id,
      userId: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      role: member.role,
    })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, active.id))
    .orderBy(member.createdAt)
    .all()
  const invitations =
    active.personalOwnerId || active.role === 'member'
      ? []
      : db
          .select({ id: invitation.id, email: invitation.email, role: invitation.role })
          .from(invitation)
          .where(
            and(
              eq(invitation.organizationId, active.id),
              eq(invitation.status, 'pending'),
              gt(invitation.expiresAt, new Date()),
            ),
          )
          .orderBy(invitation.createdAt)
          .all()
  return {
    policy,
    account: {
      theme,
      defaults,
      calendarEnabled,
      id,
      name,
      email,
      image: image ?? null,
      timeZone,
      instanceAdmin,
      active,
      workspaces,
      members,
      invitations,
    },
  }
}
export type Account = NonNullable<Awaited<ReturnType<typeof accountView>>['account']>

export async function workspaceAction(
  { auth, db, env, headers }: Context,
  input: WorkspaceAction,
): Promise<{ link?: string }> {
  const session = await currentSession(auth, headers)
  if (!session) throw new WorkspaceError('Sign in to continue.')
  const actor = session.user
  switch (input.action) {
    case 'create':
      await auth.api.createOrganization({ headers, body: { name: input.name, slug: randomUUID() } })
      return {}
    case 'switch': {
      const target = db
        .select({ id: member.id })
        .from(member)
        .innerJoin(organization, eq(organization.id, member.organizationId))
        .where(and(membership(actor.id), eq(member.organizationId, input.workspaceId)))
        .get()
      if (!target) throw new WorkspaceError('Workspace access denied.')
      await auth.api.setActiveOrganization({ headers, body: { organizationId: input.workspaceId } })
      return {}
    }
    case 'accept': {
      const target = db
        .select({ id: invitation.id })
        .from(invitation)
        .innerJoin(organization, eq(organization.id, invitation.organizationId))
        .where(
          and(
            eq(invitation.id, input.invitationId),
            eq(invitation.organizationId, input.workspaceId),
            eq(invitation.email, actor.email.toLowerCase()),
            isNull(organization.personalOwnerId),
          ),
        )
        .get()
      if (!target)
        throw new WorkspaceError('This invitation is invalid or belongs to another account.')
      await auth.api.acceptInvitation({ headers, body: { invitationId: target.id } })
      db.update(notification)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notification.workspaceId, personalId(actor.id)),
            eq(notification.userId, actor.id),
            eq(notification.invitationId, target.id),
          ),
        )
        .run()
      publishChange(db, personalId(actor.id))
      return {}
    }
    case 'theme':
      requireWorkspace(db, session)
      db.update(user).set({ theme: input.theme }).where(eq(user.id, actor.id)).run()
      return {}
    case 'defaults':
      requireWorkspace(db, session)
      db.update(user)
        .set({ timedMinutes: input.timedMinutes, allDayTime: input.allDayTime })
        .where(eq(user.id, actor.id))
        .run()
      return {}
    case 'profile':
      requireWorkspace(db, session)
      db.transaction((tx) => {
        tx.update(user)
          .set({ name: input.name, timeZone: input.timeZone })
          .where(eq(user.id, actor.id))
          .run()
        if (input.timeZone !== actor.timeZone)
          for (const id of accessibleIds(db, actor.id)) reschedule(tx, id, { userId: actor.id })
      })
      return {}
    case 'registration':
      if (!actor.instanceAdmin)
        throw new WorkspaceError('Only the instance admin can change registration.')
      if (env.TSUMIKI_REGISTRATION)
        throw new WorkspaceError('TSUMIKI_REGISTRATION sets the registration mode on the server.')
      if (input.mode === 'oidc-only' && !env.oidcProviders.length)
        throw new WorkspaceError('Configure OIDC first.')
      db.insert(instanceSettings)
        .values({ id: 1, registration: input.mode })
        .onConflictDoUpdate({ target: instanceSettings.id, set: { registration: input.mode } })
        .run()
      return {}
  }
  const active = requireWorkspace(db, session, input.workspaceId)
  if (input.action === 'rename') {
    if (active.role === 'member')
      throw new WorkspaceError('Only owners and admins can rename a workspace.')
    db.update(organization).set({ name: input.name }).where(eq(organization.id, active.id)).run()
    return {}
  }
  if (active.personalOwnerId || active.role === 'member')
    throw new WorkspaceError('You cannot manage members in this workspace.')
  if (input.action === 'invite') {
    const invite = await auth.api.createInvitation({
      headers,
      body: {
        email: input.email.toLowerCase(),
        role: input.role,
        organizationId: active.id,
      },
    })
    const recipient = db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, invite.email))
      .get()
    if (recipient) {
      const workspaceId = personalId(recipient.id)
      db.transaction((tx) =>
        notify(tx, {
          workspaceId,
          userId: recipient.id,
          invitationId: invite.id,
          kind: 'invitation',
          actorId: actor.id,
          description: active.name,
          createdAt: new Date(),
          subject: { title: 'Workspace invitation', path: '/inbox' },
        }),
      )
      publishChange(db, workspaceId)
    }
    const link = new URL('/', env.TSUMIKI_URL)
    link.hash = new URLSearchParams({ workspaceId: active.id, invitationId: invite.id }).toString()
    return { link: link.href }
  }
  if (input.action === 'cancelInvite') {
    const { count, inboxes } = db.transaction((tx) =>
      cancelInvitations(tx, active.id, { id: input.invitationId }),
    )
    if (!count) throw new WorkspaceError('This invitation is no longer pending.')
    for (const id of inboxes) publishChange(db, id)
    return {}
  }
  const target = db
    .select({ role: member.role, userId: member.userId })
    .from(member)
    .where(and(eq(member.id, input.memberId), eq(member.organizationId, active.id)))
    .get()
  if (input.action === 'remove') {
    // Admins manage members. Only an owner can remove an admin, and nobody can remove an owner.
    if (
      !target ||
      (target.role !== 'member' && (active.role !== 'owner' || target.role !== 'admin'))
    )
      throw new WorkspaceError('This member cannot be removed.')
    const inboxes = db.transaction((tx) => removeMember(tx, active.id, target.userId, actor.id))
    for (const id of [active.id, ...inboxes]) publishChange(db, id)
    return {}
  }
  if (active.role !== 'owner' || !target || target.role === 'owner')
    throw new WorkspaceError('This role cannot be changed.')
  await auth.api.updateMemberRole({
    headers,
    body: { memberId: input.memberId, role: input.role, organizationId: active.id },
  })
  return {}
}

const authorized = Symbol()
export type ProjectAccess = ReturnType<typeof memberAccess>
// Only call with a server-authenticated identity. Recheck membership on every request.
export function memberAccess(db: Database, actor: string, workspaceId: string) {
  const active = memberWorkspace(db, actor, workspaceId)
  return {
    [authorized]: true,
    workspaceId,
    actor,
    canManage: active.role === 'owner' || active.role === 'admin',
  }
}
export async function access({ auth, headers, db }: Context, workspaceId: string) {
  const session = await currentSession(auth, headers)
  if (!session) throw new WorkspaceError('Sign in to continue.')
  if (session.session.activeOrganizationId !== workspaceId)
    throw new WorkspaceError('Switch workspaces and try again.')
  return memberAccess(db, session.user.id, workspaceId)
}
