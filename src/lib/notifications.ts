import { z } from 'zod'
import { id } from './project.ts'

export const kinds = [
  'reminder',
  'overdue',
  'assigned',
  'mention',
  'comment',
  'status',
  'agent',
  'invitation',
] as const
export type Kind = (typeof kinds)[number]

// Personal preferences group closely related kinds.
export const groups = [
  'assigned',
  'mention',
  'comment',
  'status',
  'agent',
  'reminder',
  'invitation',
] as const
export type Group = (typeof groups)[number]
export const groupLabels: Record<Group, string> = {
  assigned: 'Assigned to me',
  mention: 'Mentions',
  comment: 'New comments',
  status: 'Status changes',
  agent: 'Changes by agents',
  reminder: 'Reminders and overdue',
  invitation: 'Workspace invitations',
}
export function groupOf(kind: Kind): Group {
  return kind === 'overdue' ? 'reminder' : kind
}
// Updates to one issue within the bundling window become one notification.
export const bundled: readonly Kind[] = ['assigned', 'mention', 'comment', 'status', 'agent']

export const channels = ['inbox', 'discord', 'webhook'] as const
export type Channel = (typeof channels)[number]
export const channelLabels: Record<Channel, string> = {
  inbox: 'Inbox',
  discord: 'Discord',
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

export const destinationChannels = ['discord', 'webhook'] as const
export const destinationScopes = ['workspace', 'project', 'personal'] as const
const name = z.string().trim().min(1).max(64)
const events = z.array(z.enum(sharedEvents)).max(sharedEvents.length)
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
