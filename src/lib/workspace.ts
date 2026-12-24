import { minutes, clockTime } from './reminders.ts'
import { z } from 'zod'
export const themes = ['system', 'light', 'dark'] as const
export const registrationModes = ['open', 'invite', 'oidc-only'] as const

// OIDC-only blocks new passkey accounts, but existing ones can still sign in.
export function passkeyStatus(policy: {
  mode: (typeof registrationModes)[number]
  passkeys: boolean
}) {
  if (policy.mode !== 'oidc-only') return 'Enabled'
  return policy.passkeys ? 'Existing accounts only' : 'Disabled'
}
const id = z.string().trim().min(1).max(128)
const name = z.string().trim().min(1).max(100)
const role = z.enum(['admin', 'member'])
const timeZone = z
  .string()
  .max(100)
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone })
      return !!zone
    } catch {
      return false
    }
  })
export const inviteSchema = z.object({ workspaceId: id, invitationId: id })
export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), name }),
  z.object({ action: z.literal('rename'), workspaceId: id, name }),
  z.object({ action: z.literal('switch'), workspaceId: id }),
  inviteSchema.extend({ action: z.literal('accept') }),
  z.object({ action: z.literal('invite'), workspaceId: id, email: z.email().max(254), role }),
  z.object({ action: z.literal('remove'), workspaceId: id, memberId: id }),
  inviteSchema.extend({ action: z.literal('cancelInvite') }),
  z.object({ action: z.literal('role'), workspaceId: id, memberId: id, role }),
  z.object({
    action: z.literal('defaults'),
    timedMinutes: minutes.nullable(),
    allDayTime: clockTime.nullable(),
  }),
  z.object({ action: z.literal('theme'), theme: z.enum(themes) }),
  z.object({ action: z.literal('profile'), name, timeZone }),
  z.object({ action: z.literal('registration'), mode: z.enum(registrationModes) }),
])
export type WorkspaceAction = z.infer<typeof actionSchema>
export type Invite = z.infer<typeof inviteSchema>
