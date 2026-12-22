import { and, eq, isNotNull, isNull, lte, or } from 'drizzle-orm'
import type { Database, Environment } from '../auth/registration'
import { connector, organization } from '../db/schema'
import { syncConnector } from '../domain/sync'
import { pool } from './pool'

export async function pollConnectors(db: Database, env: Environment, now = new Date()) {
  const tasks: (() => Promise<void>)[] = []
  for (const { workspaceId } of db
    .select({ workspaceId: organization.id })
    .from(organization)
    .all()) {
    const ready = db
      .select({ id: connector.id })
      .from(connector)
      .where(
        and(
          eq(connector.workspaceId, workspaceId),
          isNotNull(connector.token),
          lte(connector.nextSyncAt, now),
          or(isNull(connector.leaseUntil), lte(connector.leaseUntil, now)),
        ),
      )
      .orderBy(connector.nextSyncAt)
      .all()
    for (const { id } of ready)
      tasks.push(async () => {
        await syncConnector(db, env, workspaceId, id, now)
      })
  }
  await pool(tasks, 4)
}
export function startConnectorWorker(db: Database, env: Environment) {
  let stopped = false
  let timer: ReturnType<typeof setTimeout>
  async function tick() {
    try {
      await pollConnectors(db, env)
    } catch {
      console.error('Connector polling failed. Retrying shortly.')
    }
    if (!stopped) {
      timer = setTimeout(tick, 5000)
      timer.unref()
    }
  }
  void tick()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
