import { and, eq } from 'drizzle-orm'
import {
  agentGrant,
  agentGrantWorkspace,
  apikey,
  connector,
  docWatcher,
  invitation,
  member,
  notification,
  oauthAccessToken,
  oauthConsent,
  oauthRefreshToken,
  pin,
  reminder,
  session,
  user,
  watcher,
} from '../db/schema'
import { personalId } from './personal'
import type { Tx } from './issues'

// Finds a grant of the user that covers the workspace.
export function ownGrant(tx: Tx, workspaceId: string, userId: string, grantId: string) {
  return tx
    .select({ grant: agentGrant })
    .from(agentGrant)
    .innerJoin(agentGrantWorkspace, eq(agentGrantWorkspace.grantId, agentGrant.id))
    .where(
      and(
        eq(agentGrantWorkspace.workspaceId, workspaceId),
        eq(agentGrant.userId, userId),
        eq(agentGrant.id, grantId),
      ),
    )
    .get()?.grant
}

// Ends the credential in all of its workspaces.
export function revokeGrant(tx: Tx, workspaceId: string, userId: string, grantId: string) {
  const row = ownGrant(tx, workspaceId, userId, grantId)
  if (!row) return false
  tx.delete(agentGrant).where(eq(agentGrant.id, row.id)).run()
  if (row.source === 'api_key') {
    tx.delete(apikey)
      .where(and(eq(apikey.id, row.credentialId), eq(apikey.referenceId, userId)))
      .run()
    return true
  }
  const reference = JSON.stringify([row.workspaceId, row.id])
  for (const table of [oauthAccessToken, oauthRefreshToken, oauthConsent])
    tx.delete(table)
      .where(
        and(
          eq(table.userId, userId),
          eq(table.referenceId, reference),
          eq(table.clientId, row.credentialId),
        ),
      )
      .run()
  return true
}

type Pending = { id: string } | { inviterId: string } | { email: string }
// Returns the personal workspaces whose inbox lost the notice about a cancelled invitation.
export function cancelInvitations(tx: Tx, workspaceId: string, match: Pending) {
  const rows = tx
    .update(invitation)
    .set({ status: 'canceled' })
    .where(
      and(
        eq(invitation.organizationId, workspaceId),
        eq(invitation.status, 'pending'),
        'id' in match
          ? eq(invitation.id, match.id)
          : 'email' in match
            ? eq(invitation.email, match.email)
            : eq(invitation.inviterId, match.inviterId),
      ),
    )
    .returning()
    .all()
  const inboxes: string[] = []
  for (const { id, email } of rows) {
    const recipient = tx.select({ id: user.id }).from(user).where(eq(user.email, email)).get()
    if (!recipient) continue
    const inbox = personalId(recipient.id)
    tx.delete(notification)
      .where(and(eq(notification.workspaceId, inbox), eq(notification.invitationId, id)))
      .run()
    inboxes.push(inbox)
  }
  return { count: rows.length, inboxes }
}

// Ends all access of a member. Nothing that acts for them may come back with a later invitation.
// Their issues, docs and comments stay, as do assignments, which show a former member.
export function removeMember(tx: Tx, workspaceId: string, userId: string, successor: string) {
  tx.delete(member)
    .where(and(eq(member.organizationId, workspaceId), eq(member.userId, userId)))
    .run()
  tx.update(session)
    .set({ activeOrganizationId: personalId(userId) })
    .where(and(eq(session.userId, userId), eq(session.activeOrganizationId, workspaceId)))
    .run()
  for (const { id } of tx
    .select({ id: agentGrant.id })
    .from(agentGrant)
    .innerJoin(agentGrantWorkspace, eq(agentGrantWorkspace.grantId, agentGrant.id))
    .where(and(eq(agentGrantWorkspace.workspaceId, workspaceId), eq(agentGrant.userId, userId)))
    .all()) {
    const inGrant = eq(agentGrantWorkspace.grantId, id)
    // A credential for several workspaces keeps working in the others.
    if (tx.select().from(agentGrantWorkspace).where(inGrant).all().length === 1)
      revokeGrant(tx, workspaceId, userId, id)
    else
      tx.delete(agentGrantWorkspace)
        .where(and(eq(agentGrantWorkspace.workspaceId, workspaceId), inGrant))
        .run()
  }
  for (const table of [reminder, watcher, docWatcher, pin])
    tx.delete(table)
      .where(and(eq(table.workspaceId, workspaceId), eq(table.userId, userId)))
      .run()
  // Syncs run with the access of the member who set them up.
  for (const row of tx.select().from(connector).where(eq(connector.workspaceId, workspaceId)).all())
    tx.update(connector)
      .set({
        userId: row.userId === userId ? successor : row.userId,
        identities: row.identities.filter((person) => person.userId !== userId),
      })
      .where(and(eq(connector.workspaceId, workspaceId), eq(connector.id, row.id)))
      .run()
  const { inboxes } = cancelInvitations(tx, workspaceId, { inviterId: userId })
  const { email } = tx.select({ email: user.email }).from(user).where(eq(user.id, userId)).get()!
  return [...inboxes, ...cancelInvitations(tx, workspaceId, { email }).inboxes]
}
