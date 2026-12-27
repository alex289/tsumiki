import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto'
import { expect, test } from 'vitest'
import { readEnv } from '../env'
import {
  PushKeyError,
  PushPayloadTooLargeError,
  boundPushPayload,
  buildVapidAuthHeader,
  encryptPushPayload,
  encryptPushPayloadWithParams,
  generateVapidKeys,
  maxPushPlaintextBytes,
  parseRetryAfterMs,
  pushTopic,
  sendWebPush,
  truncateUtf8,
  validatePushKeys,
  vapidSubject,
} from './web-push'

const env = readEnv({
  TSUMIKI_SECRET: 's'.repeat(32),
  TSUMIKI_URL: 'https://tsumiki.example.org',
})

function decryptAes128Gcm(
  encrypted: Buffer,
  uaPrivateKey: Buffer,
  uaPublicKey: Buffer,
  authSecret: Buffer,
) {
  const salt = encrypted.subarray(0, 16)
  const rs = encrypted.readUInt32BE(16)
  const idlen = encrypted.readUInt8(20)
  const asPublic = encrypted.subarray(21, 21 + idlen)
  const body = encrypted.subarray(21 + idlen)
  const ciphertext = body.subarray(0, body.length - 16)
  const authTag = body.subarray(body.length - 16)

  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(uaPrivateKey)
  const sharedSecret = ecdh.computeSecret(asPublic)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublicKey, asPublic])
  const ikm = Buffer.from(hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32))
  const cek = Buffer.from(
    hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16),
  )
  const nonce = Buffer.from(
    hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12),
  )
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce)
  decipher.setAuthTag(authTag)
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  expect(rs).toBe(4096)
  expect(decrypted[decrypted.length - 1]).toBe(0x02)
  return decrypted.subarray(0, decrypted.length - 1).toString('utf8')
}

test('encryptPushPayloadWithParams matches RFC 8291 Appendix A test vector', () => {
  const uaPublic =
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
  const auth = 'BTBZMqHH6r4Tts7J_aSIgg'
  const asPrivate = Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url')
  const salt = Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url')
  const plaintext = 'When I grow up, I want to be a watermelon'

  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(asPrivate)
  const encoded = encryptPushPayloadWithParams({ p256dh: uaPublic, auth }, plaintext, salt, ecdh)
  const expected = Buffer.from(
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml' +
      'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' +
      'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    'base64url',
  )
  expect(encoded.equals(expected)).toBe(true)
})

test('encryptPushPayload round-trips UTF-8 JSON and enforces max plaintext size and curve validity', () => {
  const client = createECDH('prime256v1')
  client.generateKeys()
  const auth = Buffer.alloc(16, 7)
  const sub = {
    p256dh: client.getPublicKey().toString('base64url'),
    auth: auth.toString('base64url'),
  }
  const payload = JSON.stringify({
    title: 'WEB-42 · Fix login',
    body: 'Alex mentioned you: check — 日本語',
    url: '/issues?project=p1&issue=i1',
  })

  const encoded = encryptPushPayload(sub, payload)
  const decoded = decryptAes128Gcm(encoded, client.getPrivateKey(), client.getPublicKey(), auth)
  expect(decoded).toBe(payload)

  // Exactly maxPushPlaintextBytes (3993) produces a 4096-byte RFC 8291 message.
  const exact = encryptPushPayload(sub, 'a'.repeat(maxPushPlaintextBytes))
  expect(exact.byteLength).toBe(4096)

  // Anything over 3993 bytes is rejected cleanly.
  expect(() => encryptPushPayload(sub, 'a'.repeat(maxPushPlaintextBytes + 1))).toThrow(
    PushPayloadTooLargeError,
  )

  // Off-curve 65-byte key with 0x04 prefix is rejected cleanly.
  const offCurve = Buffer.alloc(65, 0)
  offCurve[0] = 0x04
  expect(() => validatePushKeys(offCurve.toString('base64url'), sub.auth)).toThrow(PushKeyError)
  expect(() =>
    encryptPushPayload({ p256dh: offCurve.toString('base64url'), auth: sub.auth }, 'hi'),
  ).toThrow(PushKeyError)
})

test('truncateUtf8 and boundPushPayload cap byte length without breaking surrogate pairs', () => {
  const emojis = '🚀'.repeat(200)
  const shortened = truncateUtf8(emojis, 100)
  expect(Buffer.byteLength(shortened, 'utf8')).toBeLessThanOrEqual(100)
  expect(shortened).not.toMatch(/[\uD800-\uDBFF]$/)

  const bounded = boundPushPayload({
    title: 'A'.repeat(5000),
    body: 'B'.repeat(5000),
    url: '/issues?issue=1',
    tag: 'issue:1',
    renotify: true,
  })
  expect(Buffer.byteLength(JSON.stringify(bounded), 'utf8')).toBeLessThan(maxPushPlaintextBytes)
  expect(bounded.renotify).toBe(true)

  // Finding 2: control chars and heavy JSON escaping must never exceed maxPushPlaintextBytes.
  const hostile = boundPushPayload({
    title: '\u0001'.repeat(900) + '"\\'.repeat(1500),
    body: '\u0001'.repeat(900) + '"\\'.repeat(2000),
    url: '/issues?issue=1',
  })
  expect(Buffer.byteLength(JSON.stringify(hostile), 'utf8')).toBeLessThanOrEqual(
    maxPushPlaintextBytes,
  )
  expect(hostile.title).not.toContain('\u0001')
  expect(hostile.body).not.toContain('\u0001')
})

test('generateVapidKeys and buildVapidAuthHeader produce verifiable ES256 VAPID tokens', () => {
  const keys = generateVapidKeys()
  const rawPub = Buffer.from(keys.publicKey, 'base64url')
  expect(rawPub.length).toBe(65)
  expect(rawPub[0]).toBe(0x04)

  const header = buildVapidAuthHeader(
    'https://fcm.googleapis.com/fcm/send/abc123',
    keys,
    vapidSubject(env.TSUMIKI_URL),
    1_700_000_000,
  )
  const match = /^vapid t=([^,]+), k=(.+)$/.exec(header)
  expect(match).not.toBeNull()
  const [, jwt, k] = match!
  expect(k).toBe(keys.publicKey)

  const [h, p, s] = jwt.split('.')
  expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'ES256' })
  expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({
    aud: 'https://fcm.googleapis.com',
    exp: 1_700_000_000 + 12 * 3600,
    sub: 'https://tsumiki.example.org',
  })

  const pubKey = createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: rawPub.subarray(1, 33).toString('base64url'),
      y: rawPub.subarray(33, 65).toString('base64url'),
    },
    format: 'jwk',
  })
  const ok = verify(
    'sha256',
    Buffer.from(`${h}.${p}`),
    { key: pubKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(s, 'base64url'),
  )
  expect(ok).toBe(true)
})

test('vapidSubject, pushTopic and parseRetryAfterMs handle edge cases', () => {
  expect(vapidSubject('https://tsumiki.example.org/sub')).toBe('https://tsumiki.example.org')
  expect(vapidSubject('http://localhost:3000')).toBe('mailto:noreply@tsumiki.local')

  const topic = pushTopic('issue:12345678-1234-1234-1234-1234567890ab')
  expect(topic).toMatch(/^[A-Za-z0-9_-]{1,32}$/)

  expect(parseRetryAfterMs('120')).toBe(120_000)
  expect(parseRetryAfterMs('1')).toBe(5_000)
  expect(parseRetryAfterMs('999999')).toBe(3_600_000)
  const future = new Date(Date.now() + 90_000).toUTCString()
  expect(parseRetryAfterMs(future)).toBeGreaterThanOrEqual(80_000)
})

test('sendWebPush classifies sent, gone, permanent and transient outcomes with Topic header', async () => {
  const vapid = generateVapidKeys()
  const client = createECDH('prime256v1')
  client.generateKeys()
  const subscription = {
    endpoint: 'https://push.example.org/sub/1',
    p256dh: client.getPublicKey().toString('base64url'),
    auth: Buffer.alloc(16, 3).toString('base64url'),
  }
  const payload = { title: 'Tsumiki', body: 'Hello', url: '/inbox', tag: 'issue:1' }

  let captured: { headers: Record<string, string>; body: Buffer } | undefined
  const sent = await sendWebPush(
    env,
    subscription,
    vapid,
    payload,
    { urgency: 'high', ttl: 3600 },
    async (_url, headers, body) => {
      captured = { headers, body }
      return { status: 201 }
    },
  )
  expect(sent).toEqual({ status: 'sent' })
  expect(captured?.headers['content-encoding']).toBe('aes128gcm')
  expect(captured?.headers.urgency).toBe('high')
  expect(captured?.headers.ttl).toBe('3600')
  expect(captured?.headers.topic).toBe(pushTopic('issue:1'))
  expect(captured?.headers.authorization).toMatch(/^vapid t=.+, k=/)

  expect(
    await sendWebPush(env, subscription, vapid, payload, {}, async () => ({ status: 410 })),
  ).toEqual({
    status: 'gone',
  })
  expect(
    await sendWebPush(env, subscription, vapid, payload, {}, async () => ({ status: 404 })),
  ).toEqual({
    status: 'gone',
  })
  expect(
    await sendWebPush(env, subscription, vapid, payload, {}, async () => ({ status: 401 })),
  ).toMatchObject({
    status: 'permanent',
    code: 401,
  })
  expect(
    await sendWebPush(env, subscription, vapid, payload, {}, async () => ({ status: 413 })),
  ).toMatchObject({
    status: 'permanent',
    code: 413,
  })
  expect(
    await sendWebPush(env, subscription, vapid, payload, {}, async () => ({
      status: 429,
      retryAfter: '120',
    })),
  ).toEqual({ status: 'transient', retryAfterMs: 120_000 })
  expect(
    await sendWebPush(env, subscription, vapid, payload, {}, async () => {
      throw Error('network')
    }),
  ).toEqual({ status: 'transient' })
})
