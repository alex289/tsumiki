import { randomUUID } from 'node:crypto'
import { passkey } from '@better-auth/passkey'
import { APIError } from 'better-auth/api'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '../db/schema'
import { authorizeRegistration, credentials, type Database, type Environment } from './registration'

const email = z.string().trim().toLowerCase().pipe(z.email().max(254))
const authentication = z.object({ email })
const transports = z.array(z.string().max(32)).max(16).optional()
const registration = credentials
  .extend({
    email,
    name: z.string().trim().min(1).max(100),
  })
  .strict()

function checkAvailable(db: Database, address: string) {
  if (
    db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, address)).get()
  )
    throw new APIError('FORBIDDEN', { message: 'Unable to register this account.' })
}

export function passkeys(db: Database, env: Environment) {
  const { origin, hostname } = new URL(env.TSUMIKI_URL)
  return passkey({
    rpID: hostname,
    rpName: 'Tsumiki',
    origin,
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    registration: {
      requireSession: false,
      resolveUser: async ({ ctx }) => {
        if (ctx.request?.headers.get('origin') !== origin) throw new APIError('FORBIDDEN')
        // Only the name and email are kept in Better Auth's single-use challenge.
        const input = registration.safeParse(await ctx.request.json().catch(() => null))
        if (!input.success) throw new APIError('BAD_REQUEST')
        const { email, name } = input.data
        authorizeRegistration(db, env, email, false, input.data)
        checkAvailable(db, email)
        return { id: randomUUID(), name: email, displayName: name }
      },
      afterVerification: async ({ ctx, user, verification, clientData }) => {
        if (!transports.safeParse(clientData.response.transports).success)
          throw new APIError('BAD_REQUEST')
        const credentialID = verification.registrationInfo?.credential.id
        if (!ctx.body.createSession || !credentialID || !user.displayName || ctx.context.session)
          throw new APIError('FORBIDDEN')
        checkAvailable(db, user.name)
        if (
          db
            .select({ id: schema.passkey.id })
            .from(schema.passkey)
            .where(eq(schema.passkey.credentialID, credentialID))
            .get()
        )
          throw new APIError('FORBIDDEN')
        const account = await ctx.context.internalAdapter.createUser(
          {
            email: user.name,
            name: user.displayName,
            emailVerified: false,
          },
          { method: 'passkey' },
        )
        return { userId: account.id }
      },
    },
    authentication: {
      afterVerification: async ({ clientData }) => {
        // A discoverable credential can belong to a different account on the same device.
        const input = authentication.safeParse(clientData)
        if (
          !input.success ||
          !db
            .select({ id: schema.user.id })
            .from(schema.passkey)
            .innerJoin(schema.user, eq(schema.user.id, schema.passkey.userId))
            .where(
              and(
                eq(schema.passkey.credentialID, clientData.id),
                eq(schema.user.email, input.data.email),
              ),
            )
            .get()
        )
          throw new APIError('UNAUTHORIZED', { message: 'Unable to sign in.' })
      },
    },
  })
}
