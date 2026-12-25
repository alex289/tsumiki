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
  // How much the files of one workspace can take up.
  TSUMIKI_WORKSPACE_STORAGE_MB: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.coerce.number().int().positive().default(1024),
  ),
  TSUMIKI_DATA_DIR: z.string().trim().min(1).default('./data'),
  // Without a value, the instance admin chooses the mode in the settings.
  TSUMIKI_REGISTRATION: optionalSetting(z.enum(registrationModes)),
})

const text = z.string().trim().min(1)
const oidcProvider = z.object({
  NAME: text.max(50),
  ISSUER: webUrl,
  CLIENT_ID: text,
  CLIENT_SECRET: text,
})
export type OidcProvider = {
  id: string
  name: string
  issuer: string
  clientId: string
  clientSecret: string
}

const oidcVariable = /^TSUMIKI_OIDC_(0|[1-9]\d*)_(NAME|ISSUER|CLIENT_ID|CLIENT_SECRET)$/

// Providers are numbered: TSUMIKI_OIDC_0_ISSUER, TSUMIKI_OIDC_1_ISSUER and so on.
// The number is the provider ID, so gaps are fine and the others keep theirs.
function oidcProviders(source: NodeJS.ProcessEnv, invalid: string[]) {
  const settings = new Map<string, Record<string, string>>()
  for (const [key, value] of Object.entries(source)) {
    const [, id, field] = oidcVariable.exec(key) ?? []
    if (id && value) settings.set(id, { ...settings.get(id), [field]: value })
  }
  const providers: OidcProvider[] = []
  for (const [id, values] of [...settings].sort(([a], [b]) => Number(a) - Number(b))) {
    const result = oidcProvider.safeParse(values)
    if (!result.success) {
      invalid.push(
        ...result.error.issues.map((issue) => `TSUMIKI_OIDC_${id}_${issue.path.join('.')}`),
      )
      continue
    }
    const {
      NAME: name,
      ISSUER: issuer,
      CLIENT_ID: clientId,
      CLIENT_SECRET: clientSecret,
    } = result.data
    providers.push({ id, name, issuer, clientId, clientSecret })
  }
  return providers
}

export function readEnv(source: NodeJS.ProcessEnv = process.env) {
  const result = environment.safeParse(source)
  const invalid = result.success ? [] : result.error.issues.map((issue) => String(issue.path[0]))
  const providers = oidcProviders(source, invalid)
  if (result.data?.TSUMIKI_REGISTRATION === 'oidc-only' && !providers.length && !invalid.length)
    invalid.push('TSUMIKI_OIDC_0_ISSUER')
  if (!result.success || invalid.length)
    throw new Error(`Invalid or missing environment variables: ${invalid.join(', ')}`)
  return { ...result.data, oidcProviders: providers }
}
