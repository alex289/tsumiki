import { randomBytes, randomUUID } from 'node:crypto'
import { and, eq, isNotNull } from 'drizzle-orm'
import { type ConnectorCommand } from '../../lib/connectors'
import { connector, member } from '../db/schema'
import { access, type Context, WorkspaceError } from './workspaces'
import { checkProject } from './grants'
import { seal } from '../secrets'
import { adapter } from '../connectors/providers'
import { SyncError } from '../connectors/interface'
import { syncConnector } from './sync'
import { publishChange } from './events'

async function manager(ctx: Context, workspaceId: string) {
  const grant = await access(ctx, workspaceId)
  if (!grant.canManage) throw new WorkspaceError('Only owners and admins can manage connectors.')
  return grant
}
export async function connectors(ctx: Context, input: ConnectorCommand) {
  const { db, env } = ctx
  const { workspaceId, actor } = await manager(ctx, input.workspaceId)
  const scope = eq(connector.workspaceId, workspaceId)
  let webhookKey: string | undefined
  let changedId: string | undefined
  if (input.action !== 'list') {
    const existing =
      'id' in input
        ? db
            .select()
            .from(connector)
            .where(and(scope, eq(connector.id, input.id)))
            .get()
        : undefined
    if ('id' in input && !existing) throw new WorkspaceError('Connector not found.')
    if (input.action === 'disconnect') {
      db.update(connector)
        .set({
          token: null,
          webhookSecret: null,
          runId: null,
          leaseUntil: null,
          nextSyncAt: null,
          lastError: null,
        })
        .where(and(scope, eq(connector.id, input.id)))
        .run()
      publishChange(db, workspaceId)
    } else if (input.action === 'sync') {
      if (!existing?.token) throw new WorkspaceError('Reconnect this source first.')
      changedId = existing.id
    } else {
      const provider = input.action === 'connect' ? input.provider : existing!.provider
      const projectId = input.action === 'connect' ? input.projectId : existing!.projectId
      checkProject(db, workspaceId, projectId)
      if (provider === 'github' && (!input.mapping.open || !input.mapping.closed))
        throw new WorkspaceError('Map both open and closed issues.')
      if (provider === 'azure' && !input.process)
        throw new WorkspaceError('Choose an Azure DevOps process.')
      if (!Object.keys(input.mapping).length) throw new WorkspaceError('Provide a status mapping.')
      if (provider !== 'github' && input.webhook)
        throw new WorkspaceError('Webhooks are available for GitHub.')
      if (provider !== 'azure' && input.assignedToMe)
        throw new WorkspaceError('Syncing only your own items is available for Azure DevOps.')
      if (input.action === 'edit' && !existing?.token && !input.token)
        throw new WorkspaceError('Enter a new token to reconnect.')
      let previous = existing
      let remote = existing?.remote
      let remoteId = existing?.remoteId
      if (input.token) {
        const name = input.action === 'connect' ? input.remote : existing!.remote
        let source
        try {
          source = await adapter(provider).connect(name, input.token, AbortSignal.timeout(15000))
        } catch (error) {
          throw new WorkspaceError(
            error instanceof SyncError ? error.message : 'Could not verify the source.',
          )
        }
        if ((await manager(ctx, workspaceId)).actor !== actor)
          throw new WorkspaceError('Account changed.')
        // A token check may finish after another administrator disconnected the source.
        if (existing) {
          const latest = db
            .select()
            .from(connector)
            .where(and(scope, eq(connector.id, existing.id)))
            .get()
          if (
            !latest ||
            latest.token !== existing.token ||
            latest.webhookSecret !== existing.webhookSecret
          )
            throw new WorkspaceError('The connector changed. Reload and try again.')
        }
        remote = source.name
        remoteId = source.id
        if (existing && existing.remoteId !== remoteId)
          throw new WorkspaceError('The remote project identity changed.')
        if (input.action === 'connect') {
          previous = db
            .select()
            .from(connector)
            .where(
              and(
                scope,
                eq(connector.projectId, projectId),
                eq(connector.provider, provider),
                eq(connector.remoteId, remoteId),
              ),
            )
            .get()
          if (previous?.token)
            throw new WorkspaceError('This source is already connected to that project.')
        }
      }
      const identities = input.identities ?? previous?.identities ?? []
      if (identities.length) {
        const members = new Set(
          db
            .select({ id: member.userId })
            .from(member)
            .where(eq(member.organizationId, workspaceId))
            .all()
            .map((row) => row.id),
        )
        if (identities.some((person) => !members.has(person.userId)))
          throw new WorkspaceError('Choose a current workspace member for every mapping.')
        if (
          new Set(identities.map((person) => person.identity.toLowerCase())).size !==
          identities.length
        )
          throw new WorkspaceError('Map each source identity only once.')
      }
      const id = previous?.id ?? randomUUID()
      const binding = { id, workspaceId, channel: provider }
      if (input.webhook && !previous?.webhookSecret) webhookKey = randomBytes(32).toString('hex')
      const values = {
        userId: actor,
        provider,
        projectId,
        remote: remote!,
        remoteId: remoteId!,
        identities,
        mapping: input.mapping,
        process: provider === 'github' ? null : (input.process ?? null),
        assignedToMe: input.assignedToMe ?? previous?.assignedToMe ?? false,
        intervalMinutes: input.intervalMinutes,
        token: input.token
          ? seal(env, { ...binding, purpose: 'token' }, input.token)
          : previous!.token,
        webhookSecret: !input.webhook
          ? null
          : webhookKey
            ? seal(env, { ...binding, purpose: 'signature' }, webhookKey)
            : previous!.webhookSecret,
        nextSyncAt: new Date(),
        runId: null,
        leaseUntil: null,
        lastError: null,
      }
      if (previous)
        db.update(connector)
          .set(values)
          .where(and(scope, eq(connector.id, id)))
          .run()
      else
        db.insert(connector)
          .values({ ...values, id, workspaceId, createdAt: new Date() })
          .run()
      changedId = id
    }
    if (changedId) await syncConnector(db, env, workspaceId, changedId, new Date(), true)
  }
  await manager(ctx, workspaceId)
  const rows = db
    .select({
      id: connector.id,
      provider: connector.provider,
      projectId: connector.projectId,
      remote: connector.remote,
      process: connector.process,
      identities: connector.identities,
      mapping: connector.mapping,
      assignedToMe: connector.assignedToMe,
      intervalMinutes: connector.intervalMinutes,
      lastSyncAt: connector.lastSyncAt,
      lastError: connector.lastError,
      connected: isNotNull(connector.token).mapWith(Boolean),
      webhook: isNotNull(connector.webhookSecret).mapWith(Boolean),
      running: isNotNull(connector.runId).mapWith(Boolean),
    })
    .from(connector)
    .where(scope)
    .orderBy(connector.createdAt)
    .all()
  const entries = rows.map((row) => {
    const hook = new URL('/api/github', env.TSUMIKI_URL)
    hook.search = new URLSearchParams({ workspaceId, id: row.id }).toString()
    return { ...row, webhookUrl: row.webhook ? hook.href : null }
  })
  return { entries, webhookKey, changedId }
}
