import { unseal } from '../secrets'
import { lookup } from 'node:dns/promises'
import { request as https } from 'node:https'
import { request as http } from 'node:http'
import ipaddr from 'ipaddr.js'
import { isDiscordWebhook, type SignalAccount } from '../../lib/notifications'
import type { Environment } from '../auth/registration'
import type { destination } from '../db/schema'

export type Target = typeof destination.$inferSelect
export async function resolveWebhook(url: URL, hosts: readonly string[]) {
  const allowed = hosts.includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(allowed && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.hash
  )
    throw Error('Invalid destination')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = await lookup(host, { all: true })
  if (
    !addresses.length ||
    (!allowed && addresses.some((a) => ipaddr.process(a.address).range() !== 'unicast'))
  )
    throw Error('Destination unavailable')
  return addresses[0]
}
// Resolve afresh per delivery and pin the socket to the checked address.
// No redirects, no connection reuse, and no response bodies or URLs in errors.
export async function post(
  url: URL,
  payload: object,
  hosts: readonly string[] = [],
  timeout = 8000,
) {
  const signal = AbortSignal.timeout(timeout)
  const { address, family } = await resolveWebhook(url, hosts)
  const request = url.protocol === 'https:' ? https : http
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
export type SignalSecret = SignalAccount & { url: string }
// The gateway answers once Signal accepted the message and may start a JVM for each request.
// Giving up early would retry a message that still arrives. Stay below the delivery lease.
const signalTimeout = 30000
export async function send(env: Environment, target: Target, message: Message, transport = post) {
  const secret = unseal(env, target)
  if (target.channel === 'signal') {
    const { url: gateway, number, recipient } = JSON.parse(secret) as SignalSecret
    const url = new URL(gateway)
    url.pathname = url.pathname.replace(/\/$/, '') + '/v2/send'
    return transport(
      url,
      {
        number,
        recipients: [recipient],
        message: [message.title, message.description.slice(0, 4096), message.url].join('\n'),
        text_mode: 'normal',
      },
      env.TSUMIKI_WEBHOOK_HOSTS,
      signalTimeout,
    )
  }
  const url = new URL(secret)
  if (target.channel === 'webhook')
    return transport(
      url,
      {
        title: message.title,
        message: message.description,
        url: message.url,
        color: message.color,
      },
      env.TSUMIKI_WEBHOOK_HOSTS,
    )
  if (!isDiscordWebhook(url.href)) throw Error('Invalid Discord URL')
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
