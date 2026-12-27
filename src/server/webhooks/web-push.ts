import {
  ECDH,
  createCipheriv,
  createECDH,
  createHash,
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

// Largest plaintext that fits inside a 4096-byte RFC 8291 / RFC 8188 single-record message
// (86-byte header + plaintext + 1-byte delimiter + 16-byte GCM tag <= 4096).
export const maxPushPlaintextBytes = 3993

export class PushKeyError extends Error {}
export class PushPayloadTooLargeError extends Error {}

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
  renotify?: boolean
}

export type PushSendOptions = {
  urgency?: 'normal' | 'high'
  ttl?: number
  allowedHosts?: readonly string[]
}

export type PushResult =
  | { status: 'sent' }
  | { status: 'gone' }
  | { status: 'invalid_subscription'; reason: string }
  | { status: 'permanent'; code?: number; reason: string }
  | { status: 'transient'; retryAfterMs?: number }

export type PushTransportResponse = {
  status: number
  retryAfter?: string
}

export type PushTransport = (
  url: URL,
  headers: Record<string, string>,
  body: Buffer,
  hosts: readonly string[],
  timeout?: number,
) => Promise<PushTransportResponse>

function base64url(buffer: Buffer): string {
  return buffer.toString('base64url')
}

export function sanitizePushText(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) out += ' '
    else if (code < 0x20 || code === 0x7f) continue
    else out += value[i]
  }
  return out.replace(/ {2,}/g, ' ').trim()
}

export function truncateUtf8(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) return value
  const ellipsis = '…'
  const limit = Math.max(0, maxBytes - Buffer.byteLength(ellipsis, 'utf8'))
  let lo = 0
  let hi = value.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    let cut = mid
    if (cut > 0 && cut < value.length) {
      const code = value.charCodeAt(cut - 1)
      if (code >= 0xd800 && code <= 0xdbff) cut--
    }
    if (Buffer.byteLength(value.slice(0, cut), 'utf8') <= limit) lo = mid
    else hi = mid - 1
  }
  let cut = lo
  if (cut > 0 && cut < value.length) {
    const code = value.charCodeAt(cut - 1)
    if (code >= 0xd800 && code <= 0xdbff) cut--
  }
  return value.slice(0, cut) + ellipsis
}

export function pushTopic(tag: string): string {
  // RFC 8030 Topic must be at most 32 URL-safe base64 characters.
  return createHash('sha256').update(tag).digest('base64url').slice(0, 32)
}

export function validatePushKeys(
  p256dh: string,
  auth: string,
): {
  uaPublic: Buffer
  authSecret: Buffer
} {
  const uaPublic = Buffer.from(p256dh, 'base64url')
  const authSecret = Buffer.from(auth, 'base64url')
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04)
    throw new PushKeyError('Invalid push public key')
  if (authSecret.length !== 16) throw new PushKeyError('Invalid push auth secret')
  try {
    // Rejects off-curve or malformed P-256 points at subscribe and encrypt time.
    ECDH.convertKey(uaPublic, 'prime256v1')
  } catch {
    throw new PushKeyError('Invalid P-256 push public key')
  }
  return { uaPublic, authSecret }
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

// Internal deterministic implementation used by encryptPushPayload and RFC 8291 vector tests.
export function encryptPushPayloadWithParams(
  subscription: Pick<PushSubscriptionSecret, 'p256dh' | 'auth'>,
  plaintext: string | Buffer,
  salt: Buffer,
  ecdh: ReturnType<typeof createECDH>,
): Buffer {
  const { uaPublic, authSecret } = validatePushKeys(subscription.p256dh, subscription.auth)
  const data = typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext
  if (data.byteLength > maxPushPlaintextBytes)
    throw new PushPayloadTooLargeError(
      `Push payload exceeds ${maxPushPlaintextBytes} bytes (${data.byteLength})`,
    )

  const asPublic = ecdh.getPublicKey()
  let sharedSecret: Buffer
  try {
    sharedSecret = ecdh.computeSecret(uaPublic)
  } catch {
    throw new PushKeyError('Invalid P-256 push public key')
  }

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic])
  const ikm = Buffer.from(hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32))
  const cek = Buffer.from(
    hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16),
  )
  const nonce = Buffer.from(
    hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12),
  )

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

// RFC 8291 + RFC 8188 aes128gcm content encryption for Web Push.
export function encryptPushPayload(
  subscription: Pick<PushSubscriptionSecret, 'p256dh' | 'auth'>,
  plaintext: string | Buffer,
): Buffer {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  return encryptPushPayloadWithParams(subscription, plaintext, randomBytes(16), ecdh)
}

export function parseRetryAfterMs(
  header: string | undefined,
  nowMs = Date.now(),
): number | undefined {
  if (!header) return undefined
  const trimmed = header.trim()
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed)
    return Math.min(Math.max(seconds * 1000, 5000), 3600_000)
  }
  const dateMs = Date.parse(trimmed)
  if (!Number.isNaN(dateMs)) {
    const delta = dateMs - nowMs
    if (delta > 0) return Math.min(Math.max(delta, 5000), 3600_000)
  }
  return undefined
}

// Resolve afresh per delivery and pin the socket to the checked address.
// No redirects, no connection reuse, and no response bodies or URLs in errors.
export async function postPush(
  url: URL,
  headers: Record<string, string>,
  body: Buffer,
  hosts: readonly string[] = [],
  timeout = 10000,
): Promise<PushTransportResponse> {
  const signal = AbortSignal.timeout(timeout)
  const { address, family } = await resolveWebhook(url, hosts)
  const request = url.protocol === 'https:' ? https : http
  return await new Promise<PushTransportResponse>((resolve, reject) => {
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
        const retryAfterHeader = response.headers['retry-after']
        const retryAfter = Array.isArray(retryAfterHeader) ? retryAfterHeader[0] : retryAfterHeader
        response.destroy()
        resolve({ status: response.statusCode ?? 0, retryAfter })
      },
    )
    req.on('error', () => reject(Error('Push delivery failed')))
    req.end(body)
  })
}

export function boundPushPayload(payload: PushPayload): PushPayload {
  let titleLimit = 200
  let bodyLimit = 800
  const cleanTitle = sanitizePushText(payload.title) || 'Tsumiki'
  const cleanBody = sanitizePushText(payload.body)
  const url = payload.url.length <= 1024 ? payload.url : '/inbox'
  const tag = payload.tag ? truncateUtf8(sanitizePushText(payload.tag), 128) : undefined

  const build = (): PushPayload => ({
    title: truncateUtf8(cleanTitle, titleLimit),
    body: truncateUtf8(cleanBody, bodyLimit),
    url,
    ...(tag ? { tag } : {}),
    ...(payload.renotify ? { renotify: true } : {}),
  })

  let result = build()
  // Measure the actual JSON-escaped UTF-8 size so quotes/backslashes/unicode can never exceed 3,993 bytes.
  while (
    Buffer.byteLength(JSON.stringify(result), 'utf8') > maxPushPlaintextBytes &&
    (bodyLimit > 32 || titleLimit > 32)
  ) {
    if (bodyLimit > 32) bodyLimit = Math.max(32, Math.floor(bodyLimit / 2))
    else titleLimit = Math.max(32, Math.floor(titleLimit / 2))
    result = build()
  }
  return result
}

export async function sendWebPush(
  env: Environment,
  subscription: PushSubscriptionSecret,
  vapid: VapidKeys,
  payload: PushPayload,
  options: PushSendOptions = {},
  transport: PushTransport = postPush,
): Promise<PushResult> {
  let url: URL
  try {
    url = new URL(subscription.endpoint)
  } catch {
    return { status: 'invalid_subscription', reason: 'Invalid push endpoint' }
  }
  let encoded: Buffer
  try {
    encoded = encryptPushPayload(subscription, JSON.stringify(boundPushPayload(payload)))
  } catch (error) {
    if (error instanceof PushKeyError)
      return { status: 'invalid_subscription', reason: error.message }
    if (error instanceof PushPayloadTooLargeError)
      return { status: 'permanent', reason: error.message }
    return { status: 'permanent', reason: 'Push encryption failed' }
  }
  const headers: Record<string, string> = {
    authorization: buildVapidAuthHeader(url.href, vapid, vapidSubject(env.TSUMIKI_URL)),
    'content-encoding': 'aes128gcm',
    'content-type': 'application/octet-stream',
    ttl: String(options.ttl ?? 86400),
    urgency: options.urgency ?? 'normal',
  }
  if (payload.tag) headers.topic = pushTopic(payload.tag)
  try {
    const response = await transport(url, headers, encoded, options.allowedHosts ?? [])
    if (response.status >= 200 && response.status < 300) return { status: 'sent' }
    if (response.status === 404 || response.status === 410) return { status: 'gone' }
    if (
      response.status === 400 ||
      response.status === 401 ||
      response.status === 403 ||
      response.status === 413
    ) {
      return {
        status: 'permanent',
        code: response.status,
        reason: `Push service rejected delivery (HTTP ${response.status})`,
      }
    }
    return {
      status: 'transient',
      retryAfterMs: parseRetryAfterMs(response.retryAfter),
    }
  } catch {
    return { status: 'transient' }
  }
}
