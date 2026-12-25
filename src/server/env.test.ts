import { expect, test } from 'vitest'
import { readEnv } from './env'

const required = { TSUMIKI_SECRET: 'x'.repeat(32) }
const company = {
  TSUMIKI_OIDC_0_NAME: 'Company login',
  TSUMIKI_OIDC_0_ISSUER: 'https://example.com/realms/tsumiki',
  TSUMIKI_OIDC_0_CLIENT_ID: 'test',
  TSUMIKI_OIDC_0_CLIENT_SECRET: 'test-secret',
}
test('uses local defaults and treats blank OIDC configuration as disabled', () => {
  expect(
    readEnv({
      ...required,
      TSUMIKI_OIDC_0_ISSUER: '',
      TSUMIKI_REGISTRATION: '',
      TSUMIKI_WORKSPACE_STORAGE_MB: '',
    }),
  ).toMatchObject({
    TSUMIKI_URL: 'http://localhost:3000',
    TSUMIKI_DATA_DIR: './data',
    TSUMIKI_REGISTRATION: undefined,
    TSUMIKI_WORKSPACE_STORAGE_MB: 1024,
    oidcProviders: [],
  })
  const storage = (value: string) => readEnv({ ...required, TSUMIKI_WORKSPACE_STORAGE_MB: value })
  expect(storage('5000').TSUMIKI_WORKSPACE_STORAGE_MB).toBe(5000)
  for (const value of ['0', '-1', '1.5', 'lots'])
    expect(() => storage(value)).toThrow('TSUMIKI_WORKSPACE_STORAGE_MB')
})
test('reads numbered OIDC providers in numeric order and allows gaps', () => {
  const provider = (n: number, name: string) => ({
    [`TSUMIKI_OIDC_${n}_NAME`]: name,
    [`TSUMIKI_OIDC_${n}_ISSUER`]: 'https://id.example.com',
    [`TSUMIKI_OIDC_${n}_CLIENT_ID`]: 'client',
    [`TSUMIKI_OIDC_${n}_CLIENT_SECRET`]: 'secret',
  })
  const { oidcProviders } = readEnv({
    ...required,
    ...provider(10, 'Last'),
    ...provider(2, 'Pocket ID'),
    ...company,
    TSUMIKI_OIDC_1_NAME: '',
    TSUMIKI_REGISTRATION: 'oidc-only',
  })
  expect(oidcProviders.map(({ id, name }) => [id, name])).toEqual([
    ['0', 'Company login'],
    ['2', 'Pocket ID'],
    ['10', 'Last'],
  ])
  expect(oidcProviders[0]).toEqual({
    id: '0',
    name: 'Company login',
    issuer: 'https://example.com/realms/tsumiki',
    clientId: 'test',
    clientSecret: 'test-secret',
  })
})
test.each(Object.keys(company))('names %s when it is missing, without any values', (key) => {
  expect(() => readEnv({ ...required, ...company, [key]: '' })).toThrow(
    new Error('Invalid or missing environment variables: ' + key),
  )
})
test.each([
  { TSUMIKI_URL: 'file:///data' },
  { TSUMIKI_DATA_DIR: ' ' },
  { TSUMIKI_REGISTRATION: 'unknown' },
  { TSUMIKI_REGISTRATION: 'oidc-only' },
  { TSUMIKI_OIDC_1_CLIENT_ID: 'test' },
  { ...company, TSUMIKI_OIDC_0_ISSUER: 'invalid' },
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

test('plain HTTP is limited to loopback hosts, where browsers allow passkeys', () => {
  for (const TSUMIKI_URL of [
    'http://127.0.0.1:3000',
    'http://[::1]:3000',
    'http://app.localhost',
    'https://tsumiki.example.org',
  ])
    expect(readEnv({ ...required, TSUMIKI_URL }).TSUMIKI_URL).toBe(TSUMIKI_URL)
  for (const TSUMIKI_URL of ['http://192.168.1.10:3000', 'http://localhost.example.org'])
    expect(() => readEnv({ ...required, TSUMIKI_URL })).toThrow('TSUMIKI_URL')
})

test('trusted proxies are addresses or CIDR ranges', () => {
  expect(readEnv(required).TSUMIKI_TRUSTED_PROXIES).toEqual([])
  expect(
    readEnv({ ...required, TSUMIKI_TRUSTED_PROXIES: '172.16.0.0/12, ::1' }).TSUMIKI_TRUSTED_PROXIES,
  ).toEqual(['172.16.0.0/12', '::1'])
  for (const value of ['proxy.lan', '10.0.0.0/99', '*'])
    expect(() => readEnv({ ...required, TSUMIKI_TRUSTED_PROXIES: value })).toThrow(
      'TSUMIKI_TRUSTED_PROXIES',
    )
})
