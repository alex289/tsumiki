import { timingSafeEqual } from 'node:crypto'
import { APIError } from 'better-auth/api'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { getDatabase } from '../db/client'
import { instanceSettings, invitation, organization, passkey, user } from '../db/schema'
import type { readEnv } from '../env'

export type Database = ReturnType<typeof getDatabase>
export type Environment = ReturnType<typeof readEnv>

export function registrationPolicy(db: Database, env: Environment) {
  // A mode set on the server always wins. Only without one does the admin setting apply.
  const mode =
    env.TSUMIKI_REGISTRATION ??
    db.select().from(instanceSettings).where(eq(instanceSettings.id, 1)).get()?.registration ??
    'invite'
  const first = !db.select({ id: user.id }).from(user).limit(1).get()
  return {
    mode,
    first,
    fixed: !!env.TSUMIKI_REGISTRATION,
    providers: env.oidcProviders.map(({ id, name }) => ({ id, name })),
    passkeys: !!db.select({ id: passkey.id }).from(passkey).limit(1).get(),
    setupConfigured: !!env.TSUMIKI_SETUP_TOKEN,
  }
}

export const credentials = z.object({
  setupToken: z.string().max(512).optional(),
  workspaceId: z.string().min(1).max(128).optional(),
  invitationId: z.string().min(1).max(128).optional(),
})

function matches(expected?: string, actual?: string) {
  if (!expected || !actual) return false
  const a = Buffer.from(actual)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function authorizeRegistration(
  db: Database,
  env: Environment,
  email: string,
  oidc: boolean,
  body: unknown,
) {
  const { mode, first } = registrationPolicy(db, env)
  const input = credentials.safeParse(body ?? {})
  let allowed = mode === 'open' || (mode === 'oidc-only' && oidc)
  if (mode === 'invite' && input.success) {
    const { setupToken, invitationId, workspaceId } = input.data
    if (first) allowed = !oidc && matches(env.TSUMIKI_SETUP_TOKEN, setupToken)
    else if (invitationId && workspaceId) {
      allowed = !!db
        .select({ id: invitation.id })
        .from(invitation)
        .innerJoin(organization, eq(organization.id, invitation.organizationId))
        .where(
          and(
            eq(invitation.id, invitationId),
            eq(invitation.organizationId, workspaceId),
            eq(invitation.email, email.toLowerCase()),
            eq(invitation.status, 'pending'),
            gt(invitation.expiresAt, new Date()),
            isNull(organization.personalOwnerId),
          ),
        )
        .get()
    }
  }
  if (!allowed)
    throw new APIError('FORBIDDEN', {
      // The OIDC callback only returns to the login screen for errors with a code.
      code: 'registration_not_allowed',
      message: 'Registration requires a valid invitation or setup token.',
    })
  return { data: { initialUser: first, instanceAdmin: first } }
}
