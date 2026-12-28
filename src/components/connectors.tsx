import { useId, useState } from 'react'
import { Plus, RefreshCw, X } from 'lucide-react'
import { useProject } from './projects'
import {
  CategoryDot,
  CopyField,
  ErrorBanner,
  InspectorSection,
  InspectorShell,
  IntegrationTile,
  KvList,
  KvRow,
  StatusIndicator,
  type StatusTone,
} from './integrations-ui'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { categories } from '../lib/project'
import type { manageConnectors } from '../lib/connector-api'
import {
  providerNames,
  githubMapping,
  processes,
  azureMappings,
  type Provider,
  type Process,
  type Mapping,
} from '../lib/connectors'
import { cn } from '../lib/utils'

const processItems = processes.map((p) => ({ value: p, label: p }))
const categoryItems = categories.map((c) => ({ value: c, label: c }))

export type ConnectorEntry = Exclude<
  Awaited<ReturnType<typeof manageConnectors>>,
  { error: string }
>['entries'][number]

export function connectorStatus(entry: ConnectorEntry): { tone: StatusTone; label: string } {
  if (!entry.connected) return { tone: 'muted', label: 'Disconnected' }
  if (entry.running) return { tone: 'syncing', label: 'Syncing' }
  if (entry.lastError) return { tone: 'error', label: 'Sync failed' }
  return { tone: 'ok', label: 'Connected' }
}

export function ConnectorDetail({
  entry,
  busy,
  error,
  onSync,
  onEdit,
  onDisconnect,
  onClose,
}: {
  entry: ConnectorEntry
  busy: boolean
  error: string
  onSync: () => void
  onEdit: () => void
  onDisconnect: () => void
  onClose: () => void
}) {
  const { view, account } = useProject()
  const github = entry.provider === 'github'
  const providerName = providerNames[entry.provider]
  const projectName = view?.projects.find((p) => p.id === entry.projectId)?.name ?? 'Project'
  const status = connectorStatus(entry)
  const lastSync = entry.lastSyncAt
    ? entry.lastSyncAt.toLocaleString('en-US', {
        timeZone: account.timeZone,
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'Never'

  return (
    <InspectorShell
      tile={<IntegrationTile kind={entry.provider} />}
      title={entry.remote}
      monoTitle
      subtitle={`${providerName} connector`}
      onClose={onClose}
      actions={
        entry.connected && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || entry.running}
            onClick={onSync}
          >
            <RefreshCw className={cn('size-3.5', entry.running && 'motion-safe:animate-spin')} />
            Sync now
          </Button>
        )
      }
      footer={
        entry.connected ? (
          <>
            <Button
              type="button"
              variant="outline"
              className="text-destructive"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm('Disconnect this source? Issues and local changes will be kept.')
                )
                  onDisconnect()
              }}
            >
              Disconnect
            </Button>
            <Button type="button" disabled={busy} onClick={onEdit}>
              Edit
            </Button>
          </>
        ) : (
          <Button type="button" className="ml-auto" disabled={busy} onClick={onEdit}>
            Reconnect
          </Button>
        )
      }
    >
      {error && <ErrorBanner message={error} />}
      {entry.lastError && <ErrorBanner title="Last sync failed" message={entry.lastError} />}
      <InspectorSection title="Connection">
        <KvList>
          <KvRow
            label="Status"
            value={<StatusIndicator tone={status.tone} label={status.label} />}
          />
          <KvRow label="Project" value={projectName} />
          <KvRow
            label="Polling"
            value={
              'Every ' +
              entry.intervalMinutes +
              (entry.intervalMinutes === 1 ? ' minute' : ' minutes')
            }
          />
          {github ? (
            <KvRow label="Webhook" value={entry.webhook ? 'Enabled' : 'Off'} />
          ) : (
            <>
              <KvRow label="Process" value={entry.process} />
              <KvRow label="Work items" value={entry.assignedToMe ? 'Assigned to me' : 'All'} />
            </>
          )}
          <KvRow label="Access" value="Personal access token" />
          <KvRow label="Last sync" value={lastSync} />
        </KvList>
        {github && entry.webhookUrl && (
          <CopyField compact label="Payload URL" value={entry.webhookUrl} />
        )}
      </InspectorSection>

      <InspectorSection title={github ? 'Fallback status mapping' : 'Status mapping'}>
        <div className="grid gap-1.5">
          {Object.entries(entry.mapping).map(([state, category]) => (
            <div
              key={state}
              className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
            >
              <span className="truncate font-mono text-foreground">{state}</span>
              <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-foreground">
                <CategoryDot category={category} />
                {category}
              </span>
            </div>
          ))}
        </div>
      </InspectorSection>

      <InspectorSection title="Assignee mapping">
        {entry.identities.length ? (
          <div className="grid gap-1.5">
            {entry.identities.map((person, index) => {
              const member = account.members.find((m) => m.userId === person.userId)
              return (
                <div
                  key={`${person.identity}-${index}`}
                  className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
                >
                  <span className="truncate font-mono text-foreground">{person.identity}</span>
                  <span className="truncate font-medium text-foreground">
                    {member ? member.name : person.userId}
                  </span>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-xs text-subtle">
            Exact email addresses match automatically. Add explicit mappings in Edit if logins
            differ.
          </p>
        )}
      </InspectorSection>
    </InspectorShell>
  )
}

export function ConnectorForm({
  provider,
  entry,
  busy,
  error,
  onSubmit,
  onDisconnect,
  onCancel,
  onClose,
}: {
  provider: Provider
  entry?: ConnectorEntry
  busy: boolean
  error: string
  onSubmit: (input: object) => Promise<void>
  onDisconnect?: () => void
  onCancel: () => void
  onClose: () => void
}) {
  const { view, account } = useProject()
  const formId = useId()
  const [identities, setIdentities] = useState(entry?.identities ?? [])
  const github = provider === 'github'
  const [process, setProcess] = useState<Process>(entry?.process ?? 'Agile')
  const [mapping, setMapping] = useState<Mapping>(
    entry?.mapping ?? (github ? githubMapping : azureMappings[process]),
  )
  const [state, setState] = useState('')
  const title =
    (entry?.connected ? 'Edit ' : entry ? 'Reconnect ' : 'Connect ') + providerNames[provider]
  const custom = state.trim()
  const projectItems = view?.projects.map((p) => ({ value: p.id, label: p.name })) ?? []
  const memberItems = [
    { value: '', label: 'Select member' },
    ...account.members.map((m) => ({ value: m.userId, label: m.name + ' · ' + m.email })),
  ]

  return (
    <InspectorShell
      tile={<IntegrationTile kind={provider} />}
      title={title}
      subtitle={entry ? entry.remote : 'Configure issue sync'}
      onClose={onClose}
      footer={
        <>
          {entry?.connected && onDisconnect ? (
            <Button
              type="button"
              variant="outline"
              className="text-destructive"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm('Disconnect this source? Issues and local changes will be kept.')
                )
                  onDisconnect()
              }}
            >
              Disconnect
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {entry?.connected && (
              <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              form={formId}
              disabled={busy || !Object.keys(mapping).length || (!entry && !projectItems.length)}
            >
              {busy
                ? 'Saving…'
                : entry?.connected
                  ? 'Save changes'
                  : entry
                    ? 'Reconnect'
                    : 'Connect'}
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
          const token = String(form.get('token') ?? '').trim()
          const source = entry
            ? { action: 'edit', id: entry.id }
            : {
                action: 'connect',
                provider,
                projectId: form.get('project'),
                remote: form.get('remote'),
              }
          void onSubmit({
            ...source,
            ...(token ? { token } : {}),
            ...(!github ? { process, assignedToMe: form.has('assignedToMe') } : {}),
            identities,
            mapping,
            webhook: form.has('webhook'),
            intervalMinutes: Number(form.get('interval')),
          })
        }}
      >
        {entry ? (
          <p className="rounded-lg border bg-muted/50 px-3 py-2 font-mono text-xs wrap-anywhere">
            {entry.remote} → {view?.projects.find((p) => p.id === entry.projectId)?.name}
          </p>
        ) : (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="connector-remote">{github ? 'Repository' : 'Azure project'}</Label>
              <Input
                id="connector-remote"
                name="remote"
                placeholder={github ? 'owner/repository' : 'organization/project'}
                required
                maxLength={256}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="connector-project">Tsumiki project</Label>
              <Select
                name="project"
                defaultValue={view?.current?.id ?? projectItems[0]?.value ?? ''}
                required
                items={projectItems}
              >
                <SelectTrigger id="connector-project" className="w-full">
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
          </>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="connector-pat">Personal access token</Label>
          <Input
            id="connector-pat"
            name="token"
            autoComplete="off"
            type="password"
            maxLength={2048}
            required={!entry?.connected}
            placeholder={
              entry?.connected ? 'Leave blank to keep current token' : 'Read access required'
            }
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="connector-interval">Poll every (minutes)</Label>
          <Input
            id="connector-interval"
            name="interval"
            type="number"
            min={1}
            max={1440}
            required
            defaultValue={entry?.intervalMinutes ?? 5}
          />
        </div>
        {github ? (
          <>
            <Label className="cursor-pointer font-normal">
              <Checkbox name="webhook" defaultChecked={entry?.webhook} />
              Enable signed webhook
            </Label>
            {entry?.webhookUrl ? (
              <CopyField compact label="Payload URL" value={entry.webhookUrl} />
            ) : (
              <p className="text-xs text-subtle">
                Optional for publicly reachable instances. Save to get the URL and signing secret.
              </p>
            )}
          </>
        ) : (
          <>
            <div className="grid gap-1.5">
              <Label className="cursor-pointer font-normal">
                <Checkbox
                  name="assignedToMe"
                  defaultChecked={entry?.assignedToMe}
                  aria-describedby="connector-assigned"
                />
                Only sync work items assigned to me
              </Label>
              <p id="connector-assigned" className="text-xs text-subtle">
                “Me” is the owner of the access token. Issues that are already imported keep
                syncing.
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="connector-process">Process template</Label>
              <Select
                value={process}
                items={processItems}
                onValueChange={(value) => {
                  if (!value) return
                  const preset = value as Process
                  setProcess(preset)
                  setMapping(azureMappings[preset])
                }}
              >
                <SelectTrigger id="connector-process" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {processItems.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        )}
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Assignee mapping
          </legend>
          <p className="text-xs text-subtle">
            Exact email addresses match automatically. These mappings take precedence. The first
            matching assignee appears on the board.
          </p>
          {identities.map((person, index) => (
            <div className="flex items-center gap-1.5" key={index}>
              <Input
                required
                maxLength={512}
                className="min-w-0 flex-1"
                aria-label={(github ? 'GitHub login ' : 'Azure identity ') + (index + 1)}
                placeholder={github ? 'GitHub login' : 'Azure unique name'}
                value={person.identity}
                onChange={(event) =>
                  setIdentities(
                    identities.map((row, i) =>
                      i === index ? { ...row, identity: event.target.value } : row,
                    ),
                  )
                }
              />
              <Select
                required
                value={person.userId}
                items={memberItems}
                onValueChange={(value) =>
                  setIdentities(
                    identities.map((row, i) =>
                      i === index ? { ...row, userId: value ?? '' } : row,
                    ),
                  )
                }
              >
                <SelectTrigger
                  aria-label={'Workspace member ' + (index + 1)}
                  className="min-w-0 flex-1"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {memberItems.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={'Remove mapping ' + (index + 1)}
                onClick={() => setIdentities(identities.filter((_, i) => i !== index))}
              >
                <X className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start"
            onClick={() => setIdentities([...identities, { identity: '', userId: '' }])}
          >
            <Plus className="size-3.5" />
            Add mapping
          </Button>
        </fieldset>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            {github ? 'Fallback status mapping' : 'Status mapping'}
          </legend>
          {github && (
            <p className="text-xs text-subtle">
              GitHub issue statuses map automatically. This applies to issues without one.
            </p>
          )}
          {Object.entries(mapping).map(([key, category]) => (
            <div className="flex items-center gap-1.5" key={key}>
              <div className="grid min-w-0 flex-1 grid-cols-2 items-center gap-2">
                <span className="truncate font-mono text-xs">{key}</span>
                <Select
                  value={category}
                  items={categoryItems}
                  onValueChange={(value) => {
                    if (value) setMapping({ ...mapping, [key]: value as Mapping[string] })
                  }}
                >
                  <SelectTrigger aria-label={'Map ' + key} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categoryItems.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {!github && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={'Remove ' + key}
                  onClick={() => {
                    const next = { ...mapping }
                    delete next[key]
                    setMapping(next)
                  }}
                >
                  <X className="size-4" />
                </Button>
              )}
            </div>
          ))}
          {!github && (
            <div className="flex gap-2">
              <Input
                aria-label="Custom state"
                placeholder="Custom state"
                value={state}
                maxLength={128}
                onChange={(e) => setState(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                disabled={!custom || Object.hasOwn(mapping, custom)}
                onClick={() => {
                  setMapping({ ...mapping, [custom]: 'Todo' })
                  setState('')
                }}
              >
                Add state
              </Button>
            </div>
          )}
        </fieldset>
        {error && <ErrorBanner message={error} />}
      </form>
    </InspectorShell>
  )
}

export function WebhookSecretModal({
  url,
  secret,
  onClose,
}: {
  url: string
  secret: string
  onClose: () => void
}) {
  return (
    <Modal title="Set up your GitHub webhook" onClose={onClose}>
      <div className="grid gap-4 p-5 text-sm">
        <p>
          In your repository’s webhook settings, add this URL with content type{' '}
          <code>application/json</code>. Subscribe to Issues and Milestones.
        </p>
        <CopyField label="Payload URL" value={url} />
        <CopyField label="Signing secret" value={secret} />
        <p className="text-subtle">
          Copy the secret now. Turn the webhook off and back on to generate a new one.
        </p>
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  )
}
