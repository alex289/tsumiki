import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign,
} from 'node:crypto'
import { request as http } from 'node:http'
import { request as https } from 'node:https'
import type { Environment } from '../auth/registration'
import { resolveWebhook } from './transport'

export type VapidKeys = {
  publicKey: string
  privateKey: string
}

export type PushSubscriptionSecret = {
  endpoint: string
  p256dh: string
  auth: string
}

export type PushPayload = {
  title: string
  body: string
  url: string
  tag?: string
}

export type PushSendOptions = {
  urgency?: 'normal' | 'high'
  ttl?: number
}

export type PushResult = 'sent' | 'gone' | 'failed'

export type PushTransport = (
  url: URL,
  headers: Record<string, string>,
  body: Buffer,
  hosts: readonly string[],
  timeout?: number,
) => Promise<number>

function base64url(buffer: Buffer): string {
  return buffer.toString('base64url')
}

export function generateVapidKeys(): VapidKeys {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = publicKey.export({ format: 'jwk' })
  if (!jwk.x || !jwk.y) throw Error('Could not export VAPID public key')
  const rawPublic = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(jwk.x, 'base64url'),
    Buffer.from(jwk.y, 'base64url'),
  ])
  return {
    publicKey: base64url(rawPublic),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  }
}

export function vapidSubject(instanceUrl: string): string {
  const url = URL.parse(instanceUrl)
  if (url?.protocol === 'https:') return url.origin
  return 'mailto:noreply@tsumiki.local'
}

// RFC 8292 VAPID Authorization header using ES256 (IEEE P1363 signature).
export function buildVapidAuthHeader(
  endpoint: string,
  keys: VapidKeys,
  subject: string,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const origin = new URL(endpoint).origin
  const header = base64url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = base64url(
    Buffer.from(JSON.stringify({ aud: origin, exp: nowSec + 12 * 3600, sub: subject })),
  )
  const signingInput = `${header}.${claims}`
  const signature = sign('sha256', Buffer.from(signingInput), {
    key: createPrivateKey(keys.privateKey),
    dsaEncoding: 'ieee-p1363',
  })
  return `vapid t=${signingInput}.${base64url(signature)}, k=${keys.publicKey}`
}

// RFC 8291 + RFC 8188 aes128gcm content encryption for Web Push.
export function encryptPushPayload(
  subscription: Pick<PushSubscriptionSecret, 'p256dh' | 'auth'>,
  plaintext: string | Buffer,
  testVector?: { salt: Buffer; serverPrivateKey: Buffer },
): Buffer {
  const uaPublic = Buffer.from(subscription.p256dh, 'base64url')
  const authSecret = Buffer.from(subscription.auth, 'base64url')
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) throw Error('Invalid push public key')
  if (authSecret.length !== 16) throw Error('Invalid push auth secret')

  const ecdh = createECDH('prime256v1')
  if (testVector) ecdh.setPrivateKey(testVector.serverPrivateKey)
  else ecdh.generateKeys()
  const asPublic = ecdh.getPublicKey()
  const sharedSecret = ecdh.computeSecret(uaPublic)
  const salt = testVector?.salt ?? randomBytes(16)

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic])
  const ikm = Buffer.from(hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32))
  const cek = Buffer.from(
    hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16),
  )
  const nonce = Buffer.from(
    hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12),
  )

  const data = typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext
  // Single final RFC 8188 record with 0x02 delimiter and no extra padding.
  const record = Buffer.concat([data, Buffer.from([0x02])])
  const cipher = createCipheriv('aes-128-gcm', cek, nonce)
  const ciphertext = Buffer.concat([cipher.update(record), cipher.final()])
  const authTag = cipher.getAuthTag()

  const header = Buffer.alloc(21 + asPublic.length)
  salt.copy(header, 0)
  header.writeUInt32BE(4096, 16)
  header.writeUInt8(asPublic.length, 20)
  asPublic.copy(header, 21)

  return Buffer.concat([header, ciphertext, authTag])
}

// Resolve afresh per delivery and pin the socket to the checked address.
// No redirects, no connection reuse, and no response bodies or URLs in errors.
export async function postPush(
  url: URL,
  headers: Record<string, string>,
  body: Buffer,
  hosts: readonly string[] = [],
  timeout = 10000,
): Promise<number> {
  const signal = AbortSignal.timeout(timeout)
  const { address, family } = await resolveWebhook(url, hosts)
  const request = url.protocol === 'https:' ? https : http
  return await new Promise<number>((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        signal,
        agent: false,
        family,
        lookup: (_host, _options, done) => done(null, address, family),
        headers: {
          ...headers,
          'content-length': String(body.byteLength),
          'user-agent': 'Tsumiki',
        },
      },
      (response) => {
        response.destroy()
        resolve(response.statusCode ?? 0)
      },
    )
    req.on('error', () => reject(Error('Push delivery failed')))
    req.end(body)
  })
}

export async function sendWebPush(
  env: Environment,
  subscription: PushSubscriptionSecret,
  vapid: VapidKeys,
  payload: PushPayload,
  options: PushSendOptions = {},
  transport: PushTransport = postPush,
): Promise<PushResult> {
  const url = new URL(subscription.endpoint)
  const encoded = encryptPushPayload(subscription, JSON.stringify(payload))
  const headers: Record<string, string> = {
    authorization: buildVapidAuthHeader(url.href, vapid, vapidSubject(env.TSUMIKI_URL)),
    'content-encoding': 'aes128gcm',
    'content-type': 'application/octet-stream',
    ttl: String(options.ttl ?? 86400),
    urgency: options.urgency ?? 'normal',
  }
  try {
    const status = await transport(url, headers, encoded, env.TSUMIKI_WEBHOOK_HOSTS)
    if (status >= 200 && status < 300) return 'sent'
    if (status === 404 || status === 410) return 'gone'
    return 'failed'
  } catch {
    return 'failed'
  }
}
