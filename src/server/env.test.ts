import { expect, test } from 'vitest'
import { readEnv } from './env'

const required = { TSUMIKI_SECRET: 'x'.repeat(32) }
const oidc = {
  TSUMIKI_OIDC_ISSUER: 'https://example.com/realms/tsumiki',
  TSUMIKI_OIDC_CLIENT_ID: 'test',
  TSUMIKI_OIDC_CLIENT_SECRET: 'test-secret',
}
test('uses local defaults and treats blank OIDC configuration as disabled', () => {
  expect(readEnv({ ...required, TSUMIKI_OIDC_ISSUER: '' })).toMatchObject({
    TSUMIKI_URL: 'http://localhost:3000',
    TSUMIKI_DATA_DIR: './data',
    TSUMIKI_REGISTRATION: 'invite',
    TSUMIKI_OIDC_ISSUER: undefined,
  })
})
test('allows complete OIDC configuration', () => {
  expect(readEnv({ ...required, ...oidc, TSUMIKI_REGISTRATION: 'oidc-only' })).toMatchObject(oidc)
})
test.each([
  { TSUMIKI_URL: 'file:///data' },
  { TSUMIKI_DATA_DIR: ' ' },
  { TSUMIKI_REGISTRATION: 'unknown' },
  { TSUMIKI_REGISTRATION: 'oidc-only' },
  { TSUMIKI_OIDC_CLIENT_ID: 'test' },
  { ...oidc, TSUMIKI_OIDC_ISSUER: 'invalid' },
])('rejects invalid configuration %#', (overrides) => {
  expect(() => readEnv({ ...required, ...overrides })).toThrow('Invalid or missing')
})
test('reports only field names for missing or short secrets', () => {
  for (const TSUMIKI_SECRET of [undefined, 'private']) {
    expect(() => readEnv({ TSUMIKI_SECRET })).toThrow(
      /^Invalid or missing environment variables: TSUMIKI_SECRET$/,
    )
  }
})

test('webhook exceptions are explicit hostnames, never patterns or URLs', () => {
  expect(readEnv(required).TSUMIKI_WEBHOOK_HOSTS).toEqual([])
  expect(
    readEnv({ ...required, TSUMIKI_WEBHOOK_HOSTS: ' Notify.lan,127.0.0.1 ' }).TSUMIKI_WEBHOOK_HOSTS,
  ).toEqual(['notify.lan', '127.0.0.1'])
  for (const value of ['*', '*.lan', 'http://notify.lan/', 'notify.lan:8080'])
    expect(() => readEnv({ ...required, TSUMIKI_WEBHOOK_HOSTS: value })).toThrow(
      'TSUMIKI_WEBHOOK_HOSTS',
    )
})
