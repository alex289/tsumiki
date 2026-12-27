import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import type { Environment } from './auth/registration'
type Binding = {
  id: string
  workspaceId: string
  channel: 'discord' | 'signal' | 'webhook' | 'github' | 'azure' | 'push'
  purpose?: 'token' | 'signature' | 'vapid'
}
function key(env: Environment, binding: Binding) {
  return Buffer.from(
    hkdfSync(
      'sha256',
      env.TSUMIKI_SECRET,
      binding.workspaceId,
      'tsumiki:' + (binding.purpose ?? 'webhook') + ':' + binding.channel + ':' + binding.id,
      32,
    ),
  )
}
export function seal(env: Environment, binding: Binding, value: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(env, binding), iv)
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}
export function unseal(env: Environment, target: Binding & { secret: string }) {
  const data = Buffer.from(target.secret, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', key(env, target), data.subarray(0, 12))
  cipher.setAuthTag(data.subarray(12, 28))
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8')
}
