import { useEffect, useState } from 'react'
import { Plus, RefreshCw, X } from 'lucide-react'
import { useProject } from './projects'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card as UiCard, CardContent } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { categories } from '../lib/project'
import { manageConnectors } from '../lib/connector-api'
import {
  connectorCommand,
  providers,
  providerNames,
  githubMapping,
  processes,
  azureMappings,
  type Provider,
  type Process,
  type Mapping,
} from '../lib/connectors'

const processItems = processes.map((p) => ({ value: p, label: p }))
const categoryItems = categories.map((c) => ({ value: c, label: c }))

const providerPaths: Record<Provider, string> = {
  github:
    'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12',
  azure:
    'M0 8.899l2.247-2.966 8.405-3.416V.045l7.37 5.393L2.966 8.36v8.224L0 15.73zm24-4.45v14.652L18.247 24l-9.303-3.056V24l-5.978-7.416 15.057 1.798V5.438z',
}

function ProviderIcon({ provider }: { provider: Provider }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden>
      <path d={providerPaths[provider]} />
    </svg>
  )
}

type Entry = Exclude<
  Awaited<ReturnType<typeof manageConnectors>>,
  { error: string }
>['entries'][number]
type Dialog = { provider: Provider; entry?: Entry }

export function Connectors() {
  const {
    account: { active },
  } = useProject()
  if (active.role !== 'owner' && active.role !== 'admin') return null
  return <Manager key={active.id} workspaceId={active.id} />
}

function Manager({ workspaceId }: { workspaceId: string }) {
  const { view, createProject } = useProject()
  const [entries, setEntries] = useState<Entry[]>()
  const [dialog, setDialog] = useState<Dialog>()
  const [key, setKey] = useState<{ url: string; secret: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    manageConnectors({ data: { workspaceId, action: 'list' } }).then(
      (result) => {
        if (!current) return
        if ('entries' in result) setEntries(result.entries)
        else setError(result.error)
      },
      () => {
        if (current) setError('Could not load connectors.')
      },
    )
    return () => {
      current = false
    }
  }, [workspaceId, view])
  function show(next?: Dialog) {
    if (busy) return
    setDialog(next)
    setError('')
  }
  async function run(input: object) {
    const data = connectorCommand.safeParse({ ...input, workspaceId })
    if (!data.success) {
      setError('Check the token, project, polling interval and mappings.')
      return
    }
    setError('')
    setBusy(true)
    try {
      const result = await manageConnectors({ data: data.data })
      if ('error' in result) {
        setError(result.error)
        return
      }
      setEntries(result.entries)
      setDialog(undefined)
      const url = result.entries.find((row) => row.id === result.changedId)?.webhookUrl
      if (result.webhookKey && url) setKey({ url, secret: result.webhookKey })
    } catch {
      setError('Could not update connectors.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label="Connectors" className="grid min-w-0 gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Connectors</h2>
        {!!entries?.length && (
          <div className="flex flex-wrap gap-2">
            {providers
              .filter((provider) => entries.some((e) => e.provider === provider))
              .map((provider) => (
                <Button
                  key={provider}
                  disabled={busy}
                  variant="outline"
                  onClick={() => show({ provider })}
                >
                  <Plus />
                  Add {providerNames[provider]}
                </Button>
              ))}
          </div>
        )}
      </div>
      <p className="text-subtle">
        Sync issues into Tsumiki. The source manages titles, descriptions, statuses and source
        labels.
      </p>
      {view && !view.projects.length && (
        <div className="flex items-center gap-2">
          Choose a home for imported issues.
          <Button variant="outline" onClick={createProject}>
            Create project
          </Button>
        </div>
      )}
      {error && !dialog && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {providers.map((provider) => {
        const rows = entries?.filter((e) => e.provider === provider)
        return (rows?.length ? rows : [undefined]).map((entry) => (
          <ConnectorCard
            key={entry?.id ?? provider}
            provider={provider}
            entry={entry}
            edit={() => show({ provider, entry })}
            sync={() => run({ action: 'sync', id: entry?.id })}
            disabled={busy || !entries || !view?.projects.length}
          />
        ))
      })}
      {dialog && (
        <ConnectorForm {...dialog} busy={busy} error={error} close={() => show()} run={run} />
      )}
      {key && (
        <Modal title="Set up your GitHub webhook" onClose={() => setKey(undefined)}>
          <div className="grid gap-4 p-5 text-sm">
            <p>
              In your repository’s webhook settings, add this URL with content type{' '}
              <code>application/json</code>. Subscribe to Issues and Milestones.
            </p>
            <div className="grid gap-1.5">
              <Label htmlFor="connector-url">Payload URL</Label>
              <Input
                id="connector-url"
                readOnly
                value={key.url}
                onFocus={(e) => e.target.select()}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="connector-secret">Signing secret</Label>
              <Input
                id="connector-secret"
                readOnly
                value={key.secret}
                onFocus={(e) => e.target.select()}
              />
            </div>
            <p className="text-subtle">
              Copy the secret now. Turn the webhook off and back on to generate a new one.
            </p>
            <Button onClick={() => setKey(undefined)}>Done</Button>
          </div>
        </Modal>
      )}
    </section>
  )
}

function ConnectorCard({
  provider,
  entry,
  edit,
  sync,
  disabled,
}: Dialog & { edit: () => void; sync: () => void; disabled: boolean }) {
  const { view, account } = useProject()
  const github = provider === 'github'
  const name = providerNames[provider]
  const active = entry?.connected
  const status = !active
    ? 'Not connected'
    : entry.running
      ? 'Syncing'
      : entry.lastError
        ? 'Sync failed'
        : 'Connected'
  return (
    <UiCard className="min-w-0 py-0 shadow-xs">
      <CardContent className="grid gap-4 p-5">
        <article aria-label={name + ' connector'} className="grid min-w-0 gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <span
              aria-hidden
              className={
                'grid size-10 place-items-center rounded-[10px] ' +
                (github ? 'bg-foreground text-background' : 'bg-muted text-secondary-foreground')
              }
            >
              <ProviderIcon provider={provider} />
            </span>
            <div className="min-w-40 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15px] font-semibold">{name}</h3>
                <span
                  className={
                    'text-xs ' +
                    (!active
                      ? 'text-subtle'
                      : entry.lastError
                        ? 'text-destructive'
                        : 'text-emerald-600 dark:text-emerald-400')
                  }
                >
                  {active && '● '}
                  {status}
                </span>
              </div>
              <p className="text-[13px] text-subtle wrap-anywhere">
                {entry ? (
                  <>
                    <span className="font-mono text-foreground">{entry.remote}</span> →{' '}
                    {view?.projects.find((p) => p.id === entry.projectId)?.name}
                    {entry.lastSyncAt &&
                      ' · Last sync ' +
                        entry.lastSyncAt.toLocaleString('en-US', {
                          timeZone: account.timeZone,
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                  </>
                ) : github ? (
                  'Import issues from a GitHub.com repository.'
                ) : (
                  'Import work items from Azure DevOps Services with a process template.'
                )}
              </p>
            </div>
            {active && (
              <Button disabled={disabled || entry.running} variant="outline" onClick={sync}>
                <RefreshCw />
                Sync now
              </Button>
            )}
            <Button
              disabled={disabled}
              variant="outline"
              aria-label={(active ? 'Edit ' : entry ? 'Reconnect ' : 'Connect ') + name}
              onClick={edit}
            >
              {active ? 'Edit' : entry ? 'Reconnect' : 'Connect'}
            </Button>
          </div>
          {entry?.lastError && (
            <p role="alert" className="text-destructive">
              {entry.lastError}
            </p>
          )}
          {active && (
            <>
              <dl
                className={
                  'grid gap-3 text-[13px] ' + (github ? 'sm:grid-cols-3' : 'sm:grid-cols-2')
                }
              >
                {Object.entries({
                  Polling:
                    'Every ' +
                    entry.intervalMinutes +
                    (entry.intervalMinutes === 1 ? ' minute' : ' minutes'),
                  ...(github
                    ? { Webhook: entry.webhook ? 'Enabled' : 'Off' }
                    : {
                        Process: entry.process,
                        'Work items': entry.assignedToMe ? 'Assigned to me' : 'All',
                      }),
                  Access: 'Personal access token',
                }).map(([field, value]) => (
                  <div className="rounded-lg bg-muted p-3" key={field}>
                    <dt className="text-xs text-subtle">{field}</dt>
                    <dd className="mt-1 font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
              <div>
                <h4 className="mb-2 text-xs font-semibold text-muted-foreground">
                  {github ? 'Fallback status mapping' : 'Status mapping'}
                </h4>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(entry.mapping).map(([state, category]) => (
                    <Badge
                      variant="outline"
                      className="h-auto px-2.5 py-1 text-[13px] font-normal wrap-anywhere"
                      key={state}
                    >
                      <span className="font-mono">{state}</span> → {category}
                    </Badge>
                  ))}
                </div>
              </div>
            </>
          )}
        </article>
      </CardContent>
    </UiCard>
  )
}

type FormProps = Dialog & {
  busy: boolean
  error: string
  close: () => void
  run: (input: object) => Promise<void>
}
function ConnectorForm({ provider, entry, busy, error, close, run }: FormProps) {
  const { view, account } = useProject()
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
    <Modal title={title} onClose={close}>
      <form
        className="grid gap-4 p-5 text-sm"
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
          void run({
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
          <p className="font-mono wrap-anywhere">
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
              <div className="grid gap-1.5">
                <Label htmlFor="connector-payload">Payload URL</Label>
                <Input id="connector-payload" readOnly value={entry.webhookUrl} />
              </div>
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
          <legend className="mb-1 font-medium">Assignee mapping</legend>
          <p className="text-xs text-subtle">
            Exact email addresses match automatically. These mappings take precedence. The first
            matching assignee appears on the board.
          </p>
          {identities.map((person, index) => (
            <div className="flex items-center gap-2" key={index}>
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
                aria-label={'Remove mapping ' + (index + 1)}
                onClick={() => setIdentities(identities.filter((_, i) => i !== index))}
              >
                <X />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() => setIdentities([...identities, { identity: '', userId: '' }])}
          >
            <Plus />
            Add mapping
          </Button>
        </fieldset>
        <fieldset className="grid gap-2">
          <legend className="mb-2 font-medium">
            {github ? 'Fallback status mapping' : 'Status mapping'}
          </legend>
          {github && (
            <p className="text-xs text-subtle">
              GitHub issue statuses map automatically. This applies to issues without one.
            </p>
          )}
          {Object.entries(mapping).map(([key, category]) => (
            <div className="flex items-center gap-2" key={key}>
              <div className="grid min-w-0 flex-1 grid-cols-2 items-center gap-2">
                <span className="font-mono wrap-anywhere">{key}</span>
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
                  aria-label={'Remove ' + key}
                  onClick={() => {
                    const next = { ...mapping }
                    delete next[key]
                    setMapping(next)
                  }}
                >
                  <X />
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
        {error && (
          <p className="text-destructive" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-between gap-3">
          {entry?.connected && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm('Disconnect this source? Issues and local changes will be kept.')
                )
                  void run({ action: 'disconnect', id: entry.id })
              }}
            >
              Disconnect
            </Button>
          )}
          <Button type="submit" className="ml-auto" disabled={busy || !Object.keys(mapping).length}>
            {busy ? 'Saving…' : entry?.connected ? 'Save changes' : entry ? 'Reconnect' : 'Connect'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
