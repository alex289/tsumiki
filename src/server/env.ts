import ipaddr from 'ipaddr.js'
import { z } from 'zod'

import { registrationModes } from '../lib/workspace.ts'
const webUrl = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = URL.parse(value)
  if (!url) return false
  return !url.username && !url.password && !url.search && !url.hash
})
// Passkeys and OAuth need a secure context. Browsers only make an exception for loopback hosts.
const instanceUrl = webUrl.refine((value) => {
  const url = URL.parse(value)
  return (
    url?.protocol === 'https:' ||
    /^(([\w-]+\.)*localhost|127(\.\d+){3}|\[::1\])$/.test(url?.hostname ?? '')
  )
})
const optionalSetting = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional())

const list = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )
const trustedProxies = list.pipe(
  z.array(z.string().refine((s) => ipaddr.isValid(s) || ipaddr.isValidCIDR(s))),
)
const webhookHosts = list.pipe(
  z.array(
    z.string().refine((host) => {
      const url = URL.parse('https://' + host)
      return !!url && url.hostname === host && !host.includes('*')
    }),
  ),
)

const environment = z.object({
  TSUMIKI_WEBHOOK_HOSTS: webhookHosts,
  TSUMIKI_TRUSTED_PROXIES: trustedProxies,
  TSUMIKI_URL: instanceUrl.default('http://localhost:3000'),
  TSUMIKI_SECRET: z.string().trim().min(32),
  TSUMIKI_SETUP_TOKEN: optionalSetting(z.string().trim().min(32)),
  TSUMIKI_DATA_DIR: z.string().trim().min(1).default('./data'),
  // Without a value, the instance admin chooses the mode in the settings.
  TSUMIKI_REGISTRATION: optionalSetting(z.enum(registrationModes)),
  TSUMIKI_OIDC_PROVIDERS: list,
})

const text = z.string().trim().min(1)
const oidcProvider = z.object({
  ISSUER: webUrl,
  CLIENT_ID: text,
  CLIENT_SECRET: text,
  NAME: optionalSetting(text.max(50)),
})
const oidcFields = Object.keys(oidcProvider.shape)
export type OidcProvider = {
  id: string
  name: string
  issuer: string
  clientId: string
  clientSecret: string
}

// TSUMIKI_OIDC_ISSUER and its siblings describe one provider with the ID "oidc".
// Each ID in TSUMIKI_OIDC_PROVIDERS adds another one with its own TSUMIKI_OIDC_<ID>_ISSUER etc.
function oidcProviders(source: NodeJS.ProcessEnv, ids: string[], invalid: string[]) {
  const providers: OidcProvider[] = []
  function add(id: string, prefix: string, label: string) {
    const result = oidcProvider.safeParse(
      Object.fromEntries(oidcFields.map((field) => [field, source[prefix + field]])),
    )
    if (!result.success) {
      invalid.push(...result.error.issues.map((issue) => prefix + issue.path.join('.')))
      return
    }
    const { ISSUER: issuer, CLIENT_ID: clientId, CLIENT_SECRET: clientSecret, NAME } = result.data
    providers.push({ id, name: NAME ?? label, issuer, clientId, clientSecret })
  }
  if (oidcFields.some((field) => source['TSUMIKI_OIDC_' + field]))
    add('oidc', 'TSUMIKI_OIDC_', 'OIDC')
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => id === 'oidc' || !/^[a-z][a-z0-9_]{0,31}$/.test(id))
  )
    invalid.push('TSUMIKI_OIDC_PROVIDERS')
  else
    for (const id of ids)
      add(id, `TSUMIKI_OIDC_${id.toUpperCase()}_`, id[0].toUpperCase() + id.slice(1))
  return providers
}

export function readEnv(source: NodeJS.ProcessEnv = process.env) {
  const result = environment.safeParse(source)
  const invalid = result.success ? [] : result.error.issues.map((issue) => String(issue.path[0]))
  const providers = oidcProviders(source, result.data?.TSUMIKI_OIDC_PROVIDERS ?? [], invalid)
  if (result.data?.TSUMIKI_REGISTRATION === 'oidc-only' && !providers.length && !invalid.length)
    invalid.push('TSUMIKI_OIDC_ISSUER')
  if (!result.success || invalid.length)
    throw new Error(`Invalid or missing environment variables: ${invalid.join(', ')}`)
  return { ...result.data, oidcProviders: providers }
}
