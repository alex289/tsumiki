import { expect, test } from 'vitest'
import { passkeyStatus } from './workspace'

test.each([
  { mode: 'open', passkeys: false, status: 'Enabled' },
  { mode: 'invite', passkeys: false, status: 'Enabled' },
  { mode: 'oidc-only', passkeys: false, status: 'Disabled' },
  { mode: 'oidc-only', passkeys: true, status: 'Existing accounts only' },
] as const)('passkey login in $mode mode with passkeys=$passkeys is "$status"', (policy) => {
  expect(passkeyStatus(policy)).toBe(policy.status)
})
