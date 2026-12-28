import { z } from 'zod'
import { id } from './project.ts'

export const kinds = [
  'reminder',
  'overdue',
  'snooze',
  'assigned',
  'mention',
  'comment',
  'status',
  'agent',
  'invitation',
] as const
export type Kind = (typeof kinds)[number]

export const groups = kinds
export type Group = Kind
export const groupLabels: Record<Group, string> = {
  assigned: 'Assigned to me',
  mention: 'Mentions',
  comment: 'New comments',
  status: 'Status changes',
  agent: 'Changes by agents',
  reminder: 'Reminders',
  overdue: 'Overdue issues and todos',
  snooze: 'Snooze ended',
  invitation: 'Workspace invitations',
}
// Updates to one issue within the bundling window become one notification.
export const bundled: readonly Kind[] = ['assigned', 'mention', 'comment', 'status', 'agent']

export const channels = ['inbox', 'browser', 'discord', 'signal', 'webhook'] as const
export type Channel = (typeof channels)[number]
export const channelLabels: Record<Channel, string> = {
  inbox: 'Inbox',
  browser: 'Browser',
  discord: 'Discord',
  signal: 'Signal',
  webhook: 'Webhook',
}
export const notificationSettings = z.partialRecord(
  z.enum(channels),
  z.partialRecord(z.enum(groups), z.boolean()),
)
export type NotificationSettings = z.infer<typeof notificationSettings>
// Every event is on by default. External channels only deliver once the user adds a destination.
export function enabled(settings: NotificationSettings | null, channel: Channel, group: Group) {
  return settings?.[channel]?.[group] ?? true
}

export const sharedEvents = ['created', 'done', 'comment', 'status', 'agent'] as const
export type SharedEvent = (typeof sharedEvents)[number]
export const sharedEventLabels: Record<SharedEvent, string> = {
  created: 'New issues',
  done: 'Completed',
  comment: 'Comments',
  status: 'Status changes',
  agent: 'Changes by agents',
}
export const defaultSharedEvents: SharedEvent[] = ['created', 'done', 'agent']

export const destinationChannels = ['discord', 'signal', 'webhook'] as const
export const destinationScopes = ['workspace', 'project', 'personal'] as const
const name = z.string().trim().min(1).max(64)
const events = z.array(z.enum(sharedEvents)).max(sharedEvents.length)
const phoneNumber = z
  .string()
  .max(64)
  .transform((value) => value.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/))
// Group IDs as listed by signal-cli-rest-api: the prefix followed by Base64.
const signalGroup = z
  .string()
  .trim()
  .max(256)
  .regex(/^group\.[A-Za-z0-9+/]+={0,2}$/)
export const signalAccount = z.strictObject({
  number: phoneNumber,
  recipient: z.union([phoneNumber, signalGroup]),
})
export type SignalAccount = z.infer<typeof signalAccount>
export const destinationCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('list'), workspaceId: id }),
  z.strictObject({
    action: z.literal('create'),
    workspaceId: id,
    scope: z.enum(destinationScopes),
    projectId: id.optional(),
    channel: z.enum(destinationChannels),
    name,
    url: z.url().max(2048),
    signal: signalAccount.optional(),
    events,
  }),
  z.strictObject({
    action: z.literal('update'),
    workspaceId: id,
    id,
    name: name.optional(),
    events: events.optional(),
  }),
  z.strictObject({ action: z.literal('remove'), workspaceId: id, id }),
  z.strictObject({ action: z.literal('test'), workspaceId: id, id }),
])
export type DestinationCommand = z.infer<typeof destinationCommand>

const base64urlKey = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9_-]+$/)
export const pushSubscriptionInput = z.strictObject({
  endpoint: z.url().max(2048),
  p256dh: base64urlKey,
  auth: base64urlKey,
})
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInput>
export const pushCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('status'),
    workspaceId: id,
    endpoint: z.url().max(2048).optional(),
  }),
  z.strictObject({
    action: z.literal('subscribe'),
    workspaceId: id,
    subscription: pushSubscriptionInput,
  }),
  z.strictObject({
    action: z.literal('unsubscribe'),
    workspaceId: id,
    endpoint: z.url().max(2048),
  }),
  z.strictObject({
    action: z.literal('test'),
    workspaceId: id,
    endpoint: z.url().max(2048),
  }),
])
export type PushCommand = z.infer<typeof pushCommand>

const discordHosts = ['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com']
export function isDiscordWebhook(value: string) {
  const url = URL.parse(value)
  return (
    !!url &&
    url.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    !url.password &&
    discordHosts.includes(url.hostname) &&
    /^\/api(\/v\d+)?\/webhooks\/\d+\/[\w-]+\/?$/.test(url.pathname)
  )
}
