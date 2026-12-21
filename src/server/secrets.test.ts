import { expect, test } from 'vitest'
import { readEnv } from './env'
import { seal, unseal } from './secrets'

test('connector secrets cannot be moved across workspaces, credentials, connectors or providers', () => {
  const env = readEnv({ TSUMIKI_SECRET: 'x'.repeat(32) })
  const binding = { id: 'a', workspaceId: 'w', channel: 'github', purpose: 'token' } as const
  const secret = seal(env, binding, 'private credential')
  expect(secret).not.toContain('private credential')
  expect(seal(env, binding, 'private credential')).not.toBe(secret)
  expect(unseal(env, { ...binding, secret })).toBe('private credential')
  for (const change of [
    { workspaceId: 'other' },
    { id: 'b' },
    { channel: 'azure' },
    { purpose: 'signature' },
  ] as const)
    expect(() => unseal(env, { ...binding, ...change, secret })).toThrow()
})
