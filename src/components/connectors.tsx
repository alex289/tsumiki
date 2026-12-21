import { useEffect, useState } from 'react'
import { Plus, RefreshCw, X } from 'lucide-react'
import { useProject } from './projects'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Modal, fieldClass } from './ui/modal'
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
    <section aria-label="Connectors" className="grid gap-4 min-w-0">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Connectors</h2>
        {!!entries?.length && (
          <div className="flex gap-2 flex-wrap">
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
          <Card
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
          <div className="p-5 grid gap-4 text-sm">
            <p>
              In your repository’s webhook settings, add this URL with content type{' '}
              <code>application/json</code>. Subscribe to Issues and Milestones.
            </p>
            <label htmlFor="connector-url">
              Payload URL
              <Input
                id="connector-url"
                readOnly
                value={key.url}
                onFocus={(e) => e.target.select()}
              />
            </label>
            <label htmlFor="connector-secret">
              Signing secret
              <Input
                id="connector-secret"
                readOnly
                value={key.secret}
                onFocus={(e) => e.target.select()}
              />
            </label>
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

function Card({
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
    <article
      aria-label={name + ' connector'}
      className="grid min-w-0 gap-4 rounded-xl border p-5 shadow-xs"
    >
      <div className="flex flex-wrap gap-3 items-center">
        <span
          aria-hidden
          className={
            'grid size-10 rounded-[10px] place-items-center font-bold ' +
            (github ? 'bg-foreground text-background' : 'bg-muted text-secondary-foreground')
          }
        >
          {github ? 'GH' : 'AZ'}
        </span>
        <div className="flex-1 min-w-40">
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
          <dl className="grid gap-3 sm:grid-cols-3 text-[13px]">
            {Object.entries({
              Polling:
                'Every ' +
                entry.intervalMinutes +
                (entry.intervalMinutes === 1 ? ' minute' : ' minutes'),
              ...(github
                ? { Webhook: entry.webhook ? 'Enabled' : 'Off' }
                : { Process: entry.process }),
              Access: 'Personal access token',
            }).map(([field, value]) => (
              <div className="rounded-lg bg-muted p-3" key={field}>
                <dt className="text-xs text-subtle">{field}</dt>
                <dd className="mt-1 font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <div>
            <h4 className="text-xs font-semibold text-muted-foreground mb-2">Status mapping</h4>
            <div className="flex flex-wrap gap-2">
              {Object.entries(entry.mapping).map(([state, category]) => (
                <span
                  className="rounded-full border px-2.5 py-1 text-[13px] wrap-anywhere"
                  key={state}
                >
                  <span className="font-mono">{state}</span> → {category}
                </span>
              ))}
            </div>
          </div>
        </>
      )}
    </article>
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
  return (
    <Modal title={title} onClose={close}>
      <form
        className="p-5 grid gap-4 text-sm"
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
            ...(!github ? { process } : {}),
            identities,
            mapping,
            webhook: form.has('webhook'),
            intervalMinutes: Number(form.get('interval')),
          })
        }}
      >
        {entry ? (
          <p className="wrap-anywhere font-mono">
            {entry.remote} → {view?.projects.find((p) => p.id === entry.projectId)?.name}
          </p>
        ) : (
          <>
            <label htmlFor="connector-remote">
              {github ? 'Repository' : 'Azure project'}
              <Input
                id="connector-remote"
                name="remote"
                placeholder={github ? 'owner/repository' : 'organization/project'}
                required
                maxLength={256}
              />
            </label>
            <label>
              Tsumiki project
              <select
                name="project"
                className={fieldClass}
                defaultValue={view?.current?.id}
                required
              >
                {view?.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label htmlFor="connector-pat">
          Personal access token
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
        </label>
        <label htmlFor="connector-interval">
          Poll every (minutes)
          <Input
            id="connector-interval"
            name="interval"
            type="number"
            min={1}
            max={1440}
            required
            defaultValue={entry?.intervalMinutes ?? 5}
          />
        </label>
        {github ? (
          <>
            <label className="flex gap-2">
              <input name="webhook" type="checkbox" defaultChecked={entry?.webhook} />
              Enable signed webhook
            </label>
            {entry?.webhookUrl ? (
              <label htmlFor="connector-payload">
                Payload URL
                <Input id="connector-payload" readOnly value={entry.webhookUrl} />
              </label>
            ) : (
              <p className="text-xs text-subtle">
                Optional for publicly reachable instances. Save to get the URL and signing secret.
              </p>
            )}
          </>
        ) : (
          <label>
            Process template
            <select
              className={fieldClass}
              value={process}
              onChange={(e) => {
                const preset = e.target.value as Process
                setProcess(preset)
                setMapping(azureMappings[preset])
              }}
            >
              {processes.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
        )}
        <fieldset className="grid gap-2">
          <legend className="font-medium mb-1">Assignee mapping</legend>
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
              <select
                className={fieldClass + ' min-w-0 flex-1'}
                aria-label={'Workspace member ' + (index + 1)}
                required
                value={person.userId}
                onChange={(event) =>
                  setIdentities(
                    identities.map((row, i) =>
                      i === index ? { ...row, userId: event.target.value } : row,
                    ),
                  )
                }
              >
                <option value="">Select member</option>
                {account.members.map((m) => (
                  <option key={m.id} value={m.userId}>
                    {m.name} · {m.email}
                  </option>
                ))}
              </select>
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
          <legend className="font-medium mb-2">Status mapping</legend>
          {Object.entries(mapping).map(([key, category]) => (
            <div className="flex items-center gap-2" key={key}>
              <label className="grid grid-cols-2 items-center flex-1 min-w-0">
                <span className="font-mono wrap-anywhere">{key}</span>
                <select
                  aria-label={'Map ' + key}
                  value={category}
                  className={fieldClass}
                  onChange={(e) =>
                    setMapping({ ...mapping, [key]: e.target.value as Mapping[string] })
                  }
                >
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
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
