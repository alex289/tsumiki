import { z } from 'zod'

import { registrationModes } from '../lib/workspace.ts'
const webUrl = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = URL.parse(value)
  if (!url) return false
  return !url.username && !url.password && !url.search && !url.hash
})
const optionalSetting = (schema: z.ZodString | typeof webUrl) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional())

const webhookHosts = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )
  .pipe(
    z.array(
      z.string().refine((host) => {
        const url = URL.parse('https://' + host)
        return !!url && url.hostname === host && !host.includes('*')
      }),
    ),
  )

const environment = z
  .object({
    TSUMIKI_WEBHOOK_HOSTS: webhookHosts,
    TSUMIKI_URL: webUrl.default('http://localhost:3000'),
    TSUMIKI_SECRET: z.string().trim().min(32),
    TSUMIKI_SETUP_TOKEN: optionalSetting(z.string().trim().min(32)),
    TSUMIKI_DATA_DIR: z.string().trim().min(1).default('./data'),
    TSUMIKI_REGISTRATION: z.enum(registrationModes).default('invite'),
    TSUMIKI_OIDC_ISSUER: optionalSetting(webUrl),
    TSUMIKI_OIDC_CLIENT_ID: optionalSetting(z.string().trim().min(1)),
    TSUMIKI_OIDC_CLIENT_SECRET: optionalSetting(z.string().trim().min(1)),
  })
  .superRefine((env, ctx) => {
    const fields = [
      'TSUMIKI_OIDC_ISSUER',
      'TSUMIKI_OIDC_CLIENT_ID',
      'TSUMIKI_OIDC_CLIENT_SECRET',
    ] as const
    if (env.TSUMIKI_REGISTRATION === 'oidc-only' || fields.some((key) => env[key])) {
      for (const key of fields) {
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Required for OIDC' })
      }
    }
  })

export function readEnv(source: NodeJS.ProcessEnv = process.env) {
  const result = environment.safeParse(source)
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.'))
    throw new Error(`Invalid or missing environment variables: ${fields.join(', ')}`)
  }
  return result.data
}
