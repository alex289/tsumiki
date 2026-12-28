import { randomUUID } from 'node:crypto'
import { and, eq, isNotNull, isNull, lte, or } from 'drizzle-orm'
import { providerNames } from '../../lib/connectors'
import type { Database, Environment } from '../auth/registration'
import { connector, externalReference, issue, status, member, user } from '../db/schema'
import { adapter } from '../connectors/providers'
import { type ExternalItem, mappedStatus, SyncError } from '../connectors/interface'
import { unseal } from '../secrets'
import { memberAccess, type ProjectAccess } from './workspaces'
import { recordChange } from './activity'
import { issueAction, type Tx } from './issues'
import { indexLinks } from './wiki'
import { publishChange } from './events'

type Source = typeof connector.$inferSelect
function reconcile(
  tx: Tx,
  grant: ProjectAccess,
  source: Source,
  ignored: string[],
  items: ExternalItem[],
  now: Date,
) {
  const { workspaceId } = grant
  const { projectId, provider, id: connectorId, mapping } = source
  const origin = { source: 'connector', clientName: providerNames[provider] } as const
  const people = tx
    .select({ id: member.userId, email: user.email })
    .from(member)
    .innerJoin(user, eq(member.userId, user.id))
    .where(eq(member.organizationId, workspaceId))
    .all()
  const byEmail = new Map(people.map((person) => [person.email.toLowerCase(), person.id]))
  const members = new Set(people.map((person) => person.id))
  const identities = new Map(
    source.identities.map((row) => [row.identity.toLowerCase(), row.userId]),
  )
  const statuses = tx
    .select()
    .from(status)
    .where(and(eq(status.workspaceId, workspaceId), eq(status.projectId, projectId)))
    .all()
  const scope = and(
    eq(externalReference.workspaceId, workspaceId),
    eq(externalReference.connectorId, connectorId),
  )
  const previous = tx
    .select({ ref: externalReference, local: issue })
    .from(externalReference)
    .innerJoin(
      issue,
      and(
        eq(issue.id, externalReference.issueId),
        eq(issue.workspaceId, workspaceId),
        eq(issue.projectId, projectId),
      ),
    )
    .where(scope)
    .all()
  const known = new Map(previous.map((row) => [row.ref.externalId, row]))
  const seen = new Set(ignored)
  for (const item of items) {
    const { externalId, title, body, labels, state, url, number } = item
    if (seen.has(externalId)) continue
    seen.add(externalId)
    const prior = known.get(externalId)
    const statusId = mappedStatus(mapping, state, statuses, item.status)
    if (
      !prior &&
      (provider === 'github' ? state === 'closed' : ['Done', 'Cancelled'].includes(mapping[state]))
    )
      continue
    const assignees = item.assignees.map((person) => person.name)
    const sourceDueAt = item.dueAt ? new Date(item.dueAt) : null
    // Keep local values separate during source ownership. Only restore current members.
    const localAssigneeId = prior?.ref.assignees.length
      ? prior.ref.localAssigneeId
      : (prior?.local.assigneeId ?? null)
    const localDueAt = prior?.ref.sourceDueAt ? prior.ref.localDueAt : (prior?.local.dueAt ?? null)
    const localDueDate = prior?.ref.sourceDueAt
      ? prior.ref.localDueDate
      : (prior?.local.dueDate ?? null)
    const matched = item.assignees
      .map((person) => {
        const override = identities.get(person.identity.toLowerCase())
        if (override && members.has(override)) return override
        return person.email ? byEmail.get(person.email.toLowerCase()) : undefined
      })
      .find(Boolean)
    const assigneeId = assignees.length
      ? (matched ?? null)
      : localAssigneeId &&
          // A former member stays assigned until someone changes it, but is not assigned again.
          (members.has(localAssigneeId) || localAssigneeId === prior?.local.assigneeId)
        ? localAssigneeId
        : null
    const dueAt = sourceDueAt ?? localDueAt
    const dueDate = sourceDueAt ? null : localDueDate
    const dueChanged =
      dueAt?.getTime() !== prior?.local.dueAt?.getTime() ||
      dueDate !== (prior?.local.dueDate ?? null)
    const fields = { title, body, statusId, ...(dueChanged ? { dueAt, dueDate } : {}) }
    const ref = {
      labels,
      state,
      url,
      number,
      lastSyncAt: now,
      missing: false,
      assignees,
      sourceDueAt,
      localAssigneeId: assignees.length ? localAssigneeId : null,
      localDueAt: sourceDueAt ? localDueAt : null,
      localDueDate: sourceDueAt ? localDueDate : null,
    }
    const match = and(scope, eq(externalReference.externalId, externalId))
    if (
      prior &&
      prior.local.title === title &&
      prior.local.body === body &&
      prior.local.statusId === statusId &&
      prior.ref.state === state &&
      prior.local.assigneeId === assigneeId &&
      !dueChanged &&
      prior.ref.sourceDueAt?.getTime() === sourceDueAt?.getTime() &&
      JSON.stringify(prior.ref.assignees) === JSON.stringify(assignees) &&
      JSON.stringify(prior.ref.labels) === JSON.stringify(labels)
    ) {
      tx.update(externalReference).set(ref).where(match).run()
      continue
    }
    const command = prior
      ? {
          action: 'update' as const,
          issueId: prior.local.id,
          projectId,
          fields: assigneeId === prior.local.assigneeId ? fields : { ...fields, assigneeId },
        }
      : {
          action: 'issue' as const,
          projectId,
          fields: {
            ...fields,
            assigneeId,
            priority: 'None' as const,
            effort: null,
            labelIds: [],
          },
        }
    recordChange(tx, grant, command, origin, () => {
      const issueId = issueAction(tx, grant, command, connectorId)
      if (prior) tx.update(externalReference).set(ref).where(match).run()
      else
        tx.insert(externalReference)
          .values({ ...ref, issueId, workspaceId, connectorId, externalId })
          .run()
      if (prior?.local.body !== body) indexLinks(tx, workspaceId, projectId, 'issue', issueId, body)
      return issueId
    })
  }
  for (const { ref } of previous) {
    if (!seen.has(ref.externalId) && !ref.missing)
      tx.update(externalReference)
        .set({ missing: true })
        .where(and(scope, eq(externalReference.issueId, ref.issueId)))
        .run()
  }
}

// A lease prevents overlapping manual, scheduled and webhook runs. Reconfiguration clears
// runId, so a response started with old credentials cannot commit after an edit or disconnect.
export async function syncConnector(
  db: Database,
  env: Environment,
  workspaceId: string,
  id: string,
  now: Date,
  manual = false,
) {
  const runId = randomUUID()
  const scope = and(
    eq(connector.workspaceId, workspaceId),
    eq(connector.id, id),
    isNotNull(connector.token),
  )
  const source = db.transaction((tx) => {
    const row = tx
      .select()
      .from(connector)
      .where(
        and(
          scope,
          manual ? undefined : lte(connector.nextSyncAt, now),
          or(isNull(connector.leaseUntil), lte(connector.leaseUntil, now)),
        ),
      )
      .get()
    if (!row) return
    tx.update(connector)
      .set({
        runId,
        leaseUntil: new Date(+now + 180000),
        nextSyncAt: new Date(+now + row.intervalMinutes * 60000),
      })
      .where(scope)
      .run()
    return row
  })
  if (!source?.token) return
  const active = and(scope, eq(connector.runId, runId))
  const grant = () => {
    const actor = memberAccess(db, source.userId, workspaceId)
    if (!actor.canManage) throw new SyncError('An owner or admin must reconnect this source.')
    return actor
  }
  const release = { runId: null, leaseUntil: null }
  try {
    grant()
    const token = unseal(env, {
      workspaceId,
      id,
      channel: source.provider,
      purpose: 'token',
      secret: source.token,
    })
    const client = adapter(source.provider)
    const signal = AbortSignal.timeout(120000)
    const remote = await client.connect(source.remote, token, signal)
    if (remote.id !== source.remoteId) throw new SyncError('The remote project identity changed.')
    const known = source.assignedToMe
      ? db
          .select({ id: externalReference.externalId })
          .from(externalReference)
          .where(
            and(
              eq(externalReference.workspaceId, workspaceId),
              eq(externalReference.connectorId, id),
            ),
          )
          .all()
          .map((row) => row.id)
      : undefined
    const items = await client.fetch(remote, token, signal, known && { known })
    db.transaction((tx) => {
      // Read again, because an issue may have been deleted while the source was loading.
      const current = tx.select({ ignored: connector.ignored }).from(connector).where(active).get()
      if (!current) return
      reconcile(tx, grant(), source, current.ignored, items, now)
      tx.update(connector)
        .set({ ...release, lastError: null, lastSyncAt: now, remote: remote.name })
        .where(active)
        .run()
    })
  } catch (error) {
    const lastError =
      error instanceof SyncError ? error.message : 'Sync failed. Check source access and try again.'
    db.update(connector)
      .set({ ...release, lastError })
      .where(active)
      .run()
  }
  publishChange(db, workspaceId)
}
