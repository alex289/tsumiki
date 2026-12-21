import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import ipaddr from 'ipaddr.js'
import { isDiscordWebhook } from '../../lib/notifications'
import type { Environment } from '../auth/registration'
import type { destination } from '../db/schema'

export type Target = typeof destination.$inferSelect
type Binding = Pick<Target, 'id' | 'workspaceId' | 'channel'>
function key(env: Environment, binding: Binding) {
  return Buffer.from(
    hkdfSync(
      'sha256',
      env.TSUMIKI_SECRET,
      binding.workspaceId,
      'tsumiki:webhook:' + binding.channel + ':' + binding.id,
      32,
    ),
  )
}
export function seal(env: Environment, binding: Binding, url: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(env, binding), iv)
  const data = Buffer.concat([cipher.update(url, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}
function open(env: Environment, target: Target) {
  const data = Buffer.from(target.secret, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', key(env, target), data.subarray(0, 12))
  cipher.setAuthTag(data.subarray(12, 28))
  return new URL(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8'))
}

// Resolve once, reject non-public answers and pin the socket to the checked address.
// No redirects, no connection reuse, and no response bodies or URLs in errors.
export async function post(url: URL, payload: object) {
  const signal = AbortSignal.timeout(8000)
  const addresses = await lookup(url.hostname, { all: true })
  if (!addresses.length || addresses.some((a) => ipaddr.process(a.address).range() !== 'unicast'))
    throw Error('Destination unavailable')
  const { address, family } = addresses[0]
  await new Promise<void>((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        signal,
        agent: false,
        family,
        lookup: (_host, _options, done) => done(null, address, family),
        headers: { 'content-type': 'application/json', 'user-agent': 'Tsumiki' },
      },
      (response) => {
        response.destroy()
        if (response.statusCode && response.statusCode >= 200 && response.statusCode < 300)
          resolve()
        else reject(Error('Delivery failed'))
      },
    )
    req.on('error', () => reject(Error('Delivery failed')))
    req.end(JSON.stringify(payload))
  })
}

export type Message = { title: string; url: string; description: string; color: number }
export async function send(env: Environment, target: Target, message: Message, transport = post) {
  const url = open(env, target)
  if (target.channel !== 'discord' || !isDiscordWebhook(url.href))
    throw Error('Invalid Discord URL')
  url.searchParams.set('wait', 'true')
  await transport(url, {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        ...message,
        title: message.title.slice(0, 256),
        description: message.description.slice(0, 4096),
      },
    ],
  })
}
