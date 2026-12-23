import { useEffect, useState } from 'react'
import { BellRing, Plus, Send } from 'lucide-react'
import { useProject } from './projects'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { manageDestinations } from '../lib/notification-api'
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

type Entries = NonNullable<Awaited<ReturnType<typeof manageDestinations>>['entries']>
type Entry = Entries[number]
export function Destinations() {
  const { account, view } = useProject()
  const { id: workspaceId, role } = account.active
  const [entries, setEntries] = useState<Entries>()
  const [channel, setChannel] = useState<Entry['channel']>('discord')
  const [dialog, setDialog] = useState<Entry | 'new'>()
  const [scope, setScope] = useState<Entry['scope']>('personal')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const editing = typeof dialog === 'object' ? dialog : undefined
  useEffect(() => {
    manageDestinations({ data: { workspaceId, action: 'list' } }).then(
      (result) => {
        if (result.entries) setEntries(result.entries)
        else setError(result.error)
      },
      () => setError('Could not load destinations.'),
    )
  }, [workspaceId])
  function show(entry?: Entry | 'new') {
    setChannel('discord')
    setScope(entry && entry !== 'new' ? entry.scope : 'personal')
    setDialog(entry)
    setError('')
    setNotice('')
  }
  async function run(data: DestinationCommand) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await manageDestinations({ data })
      if (!result.entries) {
        setError(result.error)
        return
      }
      setEntries(result.entries)
      show()
      setNotice(
        data.action === 'test'
          ? 'Test message sent.'
          : data.action === 'remove'
            ? 'Destination removed.'
            : 'Destination saved.',
      )
    } catch {
      setError('Could not update destinations.')
    } finally {
      setBusy(false)
    }
  }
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
  const feedback = error && (
    <p role="alert" className="text-destructive">
      {error}
    </p>
  )
  return (
    <Card className="min-w-0 py-0 shadow-xs">
      <CardContent className="grid gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <BellRing className="size-4 text-agent" />
            Discord, Signal and webhooks
          </h2>
          <Button variant="outline" onClick={() => show('new')} disabled={busy || !entries}>
            <Plus />
            Add destination
          </Button>
        </div>
        <p className="text-subtle">
          Personal destinations follow your notification settings across workspaces. Shared
          destinations use their own event filters.
        </p>
        {entries?.map((entry) => (
          <div key={entry.id} className="grid gap-3 border-t pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-36 flex-1 wrap-anywhere">
                <p className="font-medium">{entry.name}</p>
                <p className="text-xs text-subtle">
                  {entry.scope === 'personal'
                    ? 'Personal'
                    : entry.scope === 'workspace'
                      ? account.active.name
                      : view?.projects.find((p) => p.id === entry.projectId)?.name}{' '}
                  · {channelLabels[entry.channel]} · {entry.hint}
                </p>
                {entry.lastError ? (
                  <p className="text-xs text-destructive">{entry.lastError}</p>
                ) : (
                  entry.lastSentAt && (
                    <p className="text-xs text-subtle">
                      Last sent{' '}
                      {entry.lastSentAt.toLocaleString('en', { timeZone: account.timeZone })}
                    </p>
                  )
                )}
              </div>
              <Button
                disabled={busy}
                variant="outline"
                onClick={() => run({ action: 'test', workspaceId, id: entry.id })}
              >
                <Send />
                Send test
              </Button>
              <Button disabled={busy} variant="outline" onClick={() => show(entry)}>
                Edit
              </Button>
            </div>
            {entry.scope !== 'personal' && (
              <div className="flex flex-wrap gap-2">
                {entry.events.map((e) => (
                  <Badge variant="outline" className="font-normal" key={e}>
                    {sharedEventLabels[e]}
                  </Badge>
                ))}
                {!entry.events.length && 'No events selected'}
              </div>
            )}
          </div>
        ))}
        {!dialog && feedback}
        {notice && <output>{notice}</output>}
        {dialog && (
          <Modal
            title={editing ? 'Edit destination' : 'Add destination'}
            onClose={() => {
              if (!busy) show()
            }}
          >
            <form
              className="grid gap-4 p-5 text-sm"
              onSubmit={(event) => {
                event.preventDefault()
                const form = new FormData(event.currentTarget)
                const name = form.get('name')
                const events = form.getAll('events')
                const data = destinationCommand.safeParse(
                  editing
                    ? { action: 'update', workspaceId, id: editing.id, name, events }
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
                if (data.success) void run(data.data)
                else
                  setError(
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
                  defaultValue={editing?.name}
                />
              </div>
              {!editing && (
                <>
                  <div className="grid gap-1.5">
                    <Label htmlFor="destination-channel">Channel</Label>
                    <Select
                      value={channel}
                      items={channelItems}
                      onValueChange={(value) => {
                        if (value) setChannel(value as Entry['channel'])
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
                        if (value) setScope(value as Entry['scope'])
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
                  <legend className="mb-2 text-sm font-medium">Events</legend>
                  {sharedEvents.map((e) => (
                    <Label
                      key={e}
                      className="cursor-pointer rounded-full border px-2.5 py-1 text-xs font-normal"
                    >
                      <Checkbox
                        name="events"
                        defaultChecked={(editing?.events ?? defaultSharedEvents).includes(e)}
                        value={e}
                      />
                      {sharedEventLabels[e]}
                    </Label>
                  ))}
                </fieldset>
              )}
              {feedback}
              <div className="flex flex-wrap justify-end gap-2">
                {editing && (
                  <Button
                    disabled={busy}
                    type="button"
                    className="mr-auto text-destructive"
                    variant="outline"
                    onClick={() => {
                      if (window.confirm('Remove this destination and its queued messages?'))
                        void run({ action: 'remove', workspaceId, id: editing.id })
                    }}
                  >
                    Remove
                  </Button>
                )}
                <Button disabled={busy} type="submit">
                  Save destination
                </Button>
              </div>
            </form>
          </Modal>
        )}
      </CardContent>
    </Card>
  )
}
