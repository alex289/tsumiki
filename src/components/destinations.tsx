import { Link, useSearch } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { Send } from 'lucide-react'
import { useProject } from './projects'
import {
  ErrorBanner,
  InspectorSection,
  InspectorShell,
  IntegrationTile,
  KvList,
  KvRow,
} from './integrations-ui'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import type { manageDestinations } from '../lib/notification-api'
import {
  channelLabels,
  defaultSharedEvents,
  destinationCommand,
  sharedEvents,
  sharedEventLabels,
  type DestinationCommand,
} from '../lib/notifications'

const channelItems = [
  { value: 'discord', label: 'Discord' },
  { value: 'signal', label: 'Signal' },
  { value: 'webhook', label: 'Outgoing webhook' },
]

const urlFields = {
  discord: { label: 'Discord webhook URL', placeholder: 'https://discord.com/api/webhooks/…' },
  signal: { label: 'Signal gateway URL', placeholder: 'https://signal.example.org' },
  webhook: { label: 'Webhook URL', placeholder: 'https://example.org/notify' },
}

export type DestinationEntries = NonNullable<
  Awaited<ReturnType<typeof manageDestinations>>['entries']
>
export type DestinationEntry = DestinationEntries[number]

export function DestinationDetail({
  entry,
  busy,
  error,
  notice,
  onTest,
  onEdit,
  onRemove,
  onClose,
}: {
  entry: DestinationEntry
  busy: boolean
  error: string
  notice: string
  onTest: () => void
  onEdit: () => void
  onRemove: () => void
  onClose: () => void
}) {
  const { account, view } = useProject()
  const { project } = useSearch({ from: '__root__' })
  const scopeLabel =
    entry.scope === 'personal'
      ? 'Only me · All workspaces'
      : entry.scope === 'workspace'
        ? account.active.name + ' (workspace)'
        : (view?.projects.find((p) => p.id === entry.projectId)?.name ?? 'Project')
  const lastSent = entry.lastSentAt
    ? entry.lastSentAt.toLocaleString('en-US', {
        timeZone: account.timeZone,
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'Never'

  return (
    <InspectorShell
      tile={<IntegrationTile kind={entry.channel} />}
      title={entry.name}
      subtitle={entry.scope === 'personal' ? 'Personal destination' : 'Shared destination'}
      onClose={onClose}
      actions={
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onTest}>
          <Send className="size-3.5" />
          Send test
        </Button>
      }
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            className="text-destructive"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Remove this destination and its queued messages?')) onRemove()
            }}
          >
            Remove
          </Button>
          <Button type="button" disabled={busy} onClick={onEdit}>
            Edit
          </Button>
        </>
      }
    >
      {error && <ErrorBanner message={error} />}
      {notice && (
        <output className="rounded-lg border bg-muted/60 px-3 py-2 text-xs text-foreground">
          {notice}
        </output>
      )}
      {entry.lastError && <ErrorBanner title="Last delivery failed" message={entry.lastError} />}
      <InspectorSection title="Delivery">
        <KvList>
          <KvRow
            label="Channel"
            value={entry.channel === 'webhook' ? 'Outgoing webhook' : channelLabels[entry.channel]}
          />
          <KvRow label="Scope" value={scopeLabel} />
          <KvRow label="Endpoint" value={entry.hint} mono />
          <KvRow label="Last sent" value={lastSent} />
        </KvList>
      </InspectorSection>

      {entry.scope !== 'personal' ? (
        <InspectorSection title="Subscribed events">
          {entry.events.length ? (
            <div className="flex flex-wrap gap-1.5">
              {entry.events.map((e) => (
                <Badge key={e} variant="outline" className="font-normal">
                  {sharedEventLabels[e]}
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-xs text-subtle">No events selected.</p>
          )}
        </InspectorSection>
      ) : (
        <p className="text-xs leading-relaxed text-subtle">
          Event selection for personal destinations is controlled by your notification matrix in{' '}
          <Link to="/settings" hash="alerts" search={{ project }} className="underline">
            Settings → Notifications
          </Link>
          .
        </p>
      )}
    </InspectorShell>
  )
}

export function DestinationForm({
  entry,
  initialChannel = 'discord',
  busy,
  error,
  onSubmit,
  onError,
  onRemove,
  onCancel,
  onClose,
}: {
  entry?: DestinationEntry
  initialChannel?: DestinationEntry['channel']
  busy: boolean
  error: string
  onSubmit: (command: DestinationCommand) => Promise<void>
  onError: (message: string) => void
  onRemove?: () => void
  onCancel: () => void
  onClose: () => void
}) {
  const { account, view } = useProject()
  const { id: workspaceId, role } = account.active
  const formId = useId()
  const [channel, setChannel] = useState<DestinationEntry['channel']>(
    entry?.channel ?? initialChannel,
  )
  const [scope, setScope] = useState<DestinationEntry['scope']>(entry?.scope ?? 'personal')

  const scopeItems = [
    { value: 'personal', label: 'Only me' },
    ...(role !== 'member'
      ? [
          { value: 'workspace', label: 'Entire workspace' },
          { value: 'project', label: 'One project' },
        ]
      : []),
  ]
  const projectItems = [
    { value: '', label: 'Select a project' },
    ...(view?.projects.map((p) => ({ value: p.id, label: p.name })) ?? []),
  ]
  const title = entry ? 'Edit destination' : 'Add destination'

  return (
    <InspectorShell
      tile={<IntegrationTile kind={channel} />}
      title={title}
      subtitle={entry ? entry.name : channelLabels[channel]}
      onClose={onClose}
      footer={
        <>
          {entry && onRemove ? (
            <Button
              disabled={busy}
              type="button"
              className="text-destructive"
              variant="outline"
              onClick={() => {
                if (window.confirm('Remove this destination and its queued messages?')) onRemove()
              }}
            >
              Remove
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {entry && (
              <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
                Cancel
              </Button>
            )}
            <Button disabled={busy} type="submit" form={formId}>
              Save destination
            </Button>
          </div>
        </>
      }
    >
      <form
        id={formId}
        className="grid gap-4 text-sm"
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          const name = form.get('name')
          const events = form.getAll('events')
          const data = destinationCommand.safeParse(
            entry
              ? { action: 'update', workspaceId, id: entry.id, name, events }
              : {
                  action: 'create',
                  workspaceId,
                  name,
                  events,
                  scope,
                  channel,
                  projectId: form.get('project') || undefined,
                  url: form.get('url'),
                  signal:
                    channel === 'signal'
                      ? { number: form.get('number'), recipient: form.get('recipient') }
                      : undefined,
                },
          )
          if (data.success) void onSubmit(data.data)
          else
            onError(
              channel === 'signal'
                ? 'Check the name, gateway URL, sender and recipient.'
                : 'Check the name, destination and URL.',
            )
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="destination-name">Destination name</Label>
          <Input
            required
            name="name"
            id="destination-name"
            maxLength={64}
            defaultValue={entry?.name}
          />
        </div>
        {!entry && (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="destination-channel">Channel</Label>
              <Select
                value={channel}
                items={channelItems}
                onValueChange={(value) => {
                  if (value) setChannel(value as DestinationEntry['channel'])
                }}
              >
                <SelectTrigger id="destination-channel" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {channelItems.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="destination-scope">Send notifications for</Label>
              <Select
                value={scope}
                items={scopeItems}
                onValueChange={(value) => {
                  if (value) setScope(value as DestinationEntry['scope'])
                }}
              >
                <SelectTrigger id="destination-scope" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {scopeItems.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {scope === 'project' && (
              <div className="grid gap-1.5">
                <Label htmlFor="destination-project">Project</Label>
                <Select name="project" defaultValue="" required items={projectItems}>
                  <SelectTrigger id="destination-project" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {projectItems.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="destination-url">{urlFields[channel].label}</Label>
              <Input
                required
                autoComplete="off"
                type="password"
                id="destination-url"
                name="url"
                maxLength={2048}
                placeholder={urlFields[channel].placeholder}
                aria-describedby={channel === 'signal' ? 'destination-gateway' : undefined}
              />
              {channel === 'signal' && (
                <p id="destination-gateway" className="text-xs text-subtle">
                  Address of your own signal-cli-rest-api server, without /v2/send.
                </p>
              )}
            </div>
            {channel === 'signal' && (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="destination-number">Sender number</Label>
                  <Input
                    required
                    autoComplete="off"
                    type="tel"
                    id="destination-number"
                    name="number"
                    maxLength={64}
                    placeholder="+1 202 555 0100"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="destination-recipient">Recipient</Label>
                  <Input
                    required
                    autoComplete="off"
                    id="destination-recipient"
                    name="recipient"
                    maxLength={256}
                    placeholder="+1 202 555 0100 or group.…"
                    aria-describedby="destination-recipient-hint"
                  />
                  <p id="destination-recipient-hint" className="text-xs text-subtle">
                    A phone number with country code or a group ID from the gateway.
                  </p>
                </div>
              </>
            )}
          </>
        )}
        {scope !== 'personal' && (
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              Events
            </legend>
            {sharedEvents.map((e) => (
              <Label
                key={e}
                className="cursor-pointer rounded-full border px-2.5 py-1 text-xs font-normal"
              >
                <Checkbox
                  name="events"
                  defaultChecked={(entry?.events ?? defaultSharedEvents).includes(e)}
                  value={e}
                />
                {sharedEventLabels[e]}
              </Label>
            ))}
          </fieldset>
        )}
        {error && <ErrorBanner message={error} />}
      </form>
    </InspectorShell>
  )
}
