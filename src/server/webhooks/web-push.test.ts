import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto'
import { expect, test } from 'vitest'
import { readEnv } from '../env'
import {
  buildVapidAuthHeader,
  encryptPushPayload,
  generateVapidKeys,
  sendWebPush,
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

test('encryptPushPayload matches RFC 8291 Appendix A test vector', () => {
  // Exact values from RFC 8291 Appendix A.
  const uaPublic =
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
  const auth = 'BTBZMqHH6r4Tts7J_aSIgg'
  const asPrivate = Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url')
  const salt = Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url')
  const plaintext = 'When I grow up, I want to be a watermelon'

  const encoded = encryptPushPayload({ p256dh: uaPublic, auth }, plaintext, {
    salt,
    serverPrivateKey: asPrivate,
  })
  const expected = Buffer.from(
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml' +
      'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' +
      'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    'base64url',
  )
  expect(encoded.equals(expected)).toBe(true)
})

test('encryptPushPayload round-trips arbitrary UTF-8 JSON payloads', () => {
  const client = createECDH('prime256v1')
  client.generateKeys()
  const auth = Buffer.alloc(16, 7)
  const payload = JSON.stringify({
    title: 'WEB-42 · Fix login',
    body: 'Alex mentioned you: check — 日本語',
    url: '/issues?project=p1&issue=i1',
  })

  const encoded = encryptPushPayload(
    {
      p256dh: client.getPublicKey().toString('base64url'),
      auth: auth.toString('base64url'),
    },
    payload,
  )
  const decoded = decryptAes128Gcm(encoded, client.getPrivateKey(), client.getPublicKey(), auth)
  expect(decoded).toBe(payload)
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

test('vapidSubject uses HTTPS origin and falls back to mailto for localhost HTTP', () => {
  expect(vapidSubject('https://tsumiki.example.org/sub')).toBe('https://tsumiki.example.org')
  expect(vapidSubject('http://localhost:3000')).toBe('mailto:noreply@tsumiki.local')
})

test('sendWebPush reports sent, gone (404/410), and failed outcomes', async () => {
  const vapid = generateVapidKeys()
  const client = createECDH('prime256v1')
  client.generateKeys()
  const subscription = {
    endpoint: 'https://push.example.org/sub/1',
    p256dh: client.getPublicKey().toString('base64url'),
    auth: Buffer.alloc(16, 3).toString('base64url'),
  }
  const payload = { title: 'Tsumiki', body: 'Hello', url: '/inbox' }

  let captured: { headers: Record<string, string>; body: Buffer } | undefined
  const sent = await sendWebPush(
    env,
    subscription,
    vapid,
    payload,
    { urgency: 'high', ttl: 3600 },
    async (_url, headers, body) => {
      captured = { headers, body }
      return 201
    },
  )
  expect(sent).toBe('sent')
  expect(captured?.headers['content-encoding']).toBe('aes128gcm')
  expect(captured?.headers.urgency).toBe('high')
  expect(captured?.headers.ttl).toBe('3600')
  expect(captured?.headers.authorization).toMatch(/^vapid t=.+, k=/)

  expect(await sendWebPush(env, subscription, vapid, payload, {}, async () => 410)).toBe('gone')
  expect(await sendWebPush(env, subscription, vapid, payload, {}, async () => 404)).toBe('gone')
  expect(await sendWebPush(env, subscription, vapid, payload, {}, async () => 500)).toBe('failed')
  expect(
    await sendWebPush(env, subscription, vapid, payload, {}, async () => {
      throw Error('network')
    }),
  ).toBe('failed')
})
