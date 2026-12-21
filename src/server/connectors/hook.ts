import { createHmac, timingSafeEqual } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Database, Environment } from '../auth/registration'
import { connector } from '../db/schema'
import { unseal } from '../secrets'
import { memberAccess } from '../domain/workspaces'

const endpoint = z.object({ workspaceId: z.string().min(1).max(128), id: z.uuid() })
const payload = z.object({ repository: z.object({ id: z.int().positive() }) })
const reply = (status: number) => new Response(null, { status })
// Treat the webhook as a wake-up signal. Only the authenticated API snapshot can change issues.
export async function githubHook(request: Request, db: Database, env: Environment) {
  const signature = request.headers.get('x-hub-signature-256')
  const parsed = endpoint.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success || !signature || !/^sha256=[a-f0-9]{64}$/.test(signature)) return reply(401)
  const { workspaceId, id } = parsed.data
  const match = and(
    eq(connector.workspaceId, workspaceId),
    eq(connector.id, id),
    eq(connector.provider, 'github'),
  )
  const target = db.select().from(connector).where(match).get()
  if (!target?.webhookSecret || !target.token || !request.body) return reply(401)
  try {
    if (!memberAccess(db, target.userId, workspaceId).canManage) return reply(401)
    const secret = unseal(env, {
      workspaceId,
      id,
      channel: 'github',
      purpose: 'signature',
      secret: target.webhookSecret,
    })
    const hash = createHmac('sha256', secret)
    const chunks: Uint8Array[] = []
    let length = 0
    const stream = request.body.getReader()
    while (true) {
      const { done, value } = await stream.read()
      if (done) break
      length += value.byteLength
      if (length > 25 * 1024 * 1024) {
        await stream.cancel()
        return reply(413)
      }
      hash.update(value)
      chunks.push(value)
    }
    if (!timingSafeEqual(hash.digest(), Buffer.from(signature.slice(7), 'hex'))) return reply(401)
    const event = request.headers.get('x-github-event')
    if (event === 'ping') return reply(204)
    if (event !== 'issues' && event !== 'milestone') return reply(204)
    const data = payload.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    if (String(data.repository.id) !== target.remoteId) return reply(403)
    db.update(connector)
      .set({ nextSyncAt: new Date() })
      .where(and(match, eq(connector.webhookSecret, target.webhookSecret)))
      .run()
    return reply(202)
  } catch {
    return reply(400)
  }
}
