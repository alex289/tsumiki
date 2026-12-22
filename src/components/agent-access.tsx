import { useEffect, useState } from 'react'
import { Check, Copy, Plus, Server } from 'lucide-react'
import { grantCommand, type GrantCommand } from '../lib/credentials'
import { manageGrants } from '../lib/grants'
import { useProject } from './projects'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  const id = label.replaceAll(' ', '-')
  return (
    <div className="grid gap-1.5">
      <Label className="text-xs text-subtle" htmlFor={id}>
        {label}
      </Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          className="bg-muted font-mono text-xs"
          readOnly
          value={value}
          onFocus={(e) => e.target.select()}
        />
        <Button
          type="button"
          aria-label={'Copy ' + label}
          variant="outline"
          onClick={() =>
            navigator.clipboard.writeText(value).then(
              () => setCopied(true),
              () => document.getElementById(id)?.focus(),
            )
          }
        >
          {copied ? <Check /> : <Copy />}
        </Button>
      </div>
    </div>
  )
}

type Result = Awaited<ReturnType<typeof manageGrants>>
export function AgentAccess() {
  const { account, view } = useProject()
  const workspaceId = account.active.id
  const [state, setState] = useState<Result>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [modal, setModal] = useState<'new' | 'secret' | Result['entries'][number]>()
  useEffect(() => {
    manageGrants({ data: { action: 'list', workspaceId } }).then(setState, () =>
      setError('Could not load connections.'),
    )
  }, [workspaceId])
  function close() {
    setModal(undefined)
    setError('')
    setState((prev) => prev && { ...prev, secret: undefined })
  }
  async function run(data: GrantCommand) {
    setBusy(true)
    setError('')
    try {
      const result = await manageGrants({ data })
      setState(result)
      setModal(result.secret ? 'secret' : undefined)
    } catch {
      setError('Could not update access. Check your workspace and try again.')
    } finally {
      setBusy(false)
    }
  }
  const date = new Intl.DateTimeFormat('en', {
    timeZone: account.timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  const projectItems = [
    { value: '', label: 'Entire workspace' },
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
            <Server className="size-4 text-agent" />
            MCP server
          </h2>
          <Button disabled={!state} onClick={() => setModal('new')}>
            <Plus />
            New API key
          </Button>
        </div>
        <p className="text-subtle">
          Connect via OAuth or an API key. Agents act as you in {account.active.name}.
        </p>
        {!modal && feedback}
        {state && (
          <>
            <CopyField label="Endpoint" value={state.endpoint} />
            {state.entries.length ? (
              <ul className="divide-y border-t">
                {state.entries.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-center gap-3 py-3 last:pb-0">
                    <div className="min-w-36 flex-1 wrap-anywhere">
                      <p className="font-medium">{entry.name}</p>
                      <p className="text-xs text-subtle">
                        {entry.source === 'mcp' ? 'OAuth' : 'API key'} ·{' '}
                        {entry.projectId
                          ? (view?.projects.find((p) => p.id === entry.projectId)?.name ??
                            'Project')
                          : 'Entire workspace'}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      {entry.scopes
                        .filter((s) => s !== 'offline_access')
                        .map((s) => (
                          <Badge
                            key={s}
                            variant="outline"
                            className="rounded bg-muted px-1.5 font-mono text-xs font-normal"
                          >
                            {s}
                          </Badge>
                        ))}
                    </div>
                    <p className="text-xs text-subtle sm:w-44">
                      {entry.lastUsedAt
                        ? 'Last used ' + date.format(entry.lastUsedAt)
                        : 'Never used'}
                    </p>
                    <Button
                      variant="outline"
                      aria-label={'Revoke ' + entry.name}
                      onClick={() => setModal(entry)}
                    >
                      Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-t pt-4 text-subtle">No connections in this workspace.</p>
            )}
          </>
        )}
        {modal && (
          <Modal
            title={
              modal === 'new'
                ? 'New API key'
                : modal === 'secret'
                  ? 'Save your API key'
                  : 'Revoke access?'
            }
            onClose={() => {
              if (!busy) close()
            }}
          >
            <div className="grid gap-4 p-5 text-sm">
              {modal === 'new' ? (
                <form
                  className="grid gap-4"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const form = new FormData(event.currentTarget)
                    const parsed = grantCommand.safeParse({
                      action: 'create',
                      workspaceId,
                      name: form.get('name'),
                      scopes: form.getAll('scope'),
                      projectId: form.get('project') || undefined,
                    })
                    if (parsed.success) void run(parsed.data)
                    else setError('Enter a name and select at least one scope.')
                  }}
                >
                  <div className="grid gap-1.5">
                    <Label htmlFor="key-name">Key name</Label>
                    <Input
                      id="key-name"
                      name="name"
                      required
                      maxLength={32}
                      placeholder="CI pipeline"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="key-project">Project access</Label>
                    <Select name="project" defaultValue="" items={projectItems}>
                      <SelectTrigger id="key-project" className="w-full">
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
                  <fieldset className="flex gap-4">
                    <legend className="mb-1.5 text-sm font-medium">Scopes</legend>
                    <Label className="cursor-pointer font-normal">
                      <Checkbox name="scope" value="read" defaultChecked /> Read
                    </Label>
                    <Label className="cursor-pointer font-normal">
                      <Checkbox name="scope" value="write" /> Write
                    </Label>
                  </fieldset>
                  <Button type="submit" disabled={busy}>
                    Create key
                  </Button>
                </form>
              ) : modal === 'secret' ? (
                <>
                  <p>Copy this key now. You won’t be able to see it again.</p>
                  <CopyField label="API key" value={state!.secret!} />
                  <Button onClick={close}>Done</Button>
                </>
              ) : (
                <>
                  <p className="wrap-anywhere">
                    {modal.name} will immediately lose this connection to {account.active.name}.
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" disabled={busy} onClick={close}>
                      Cancel
                    </Button>
                    <Button
                      disabled={busy}
                      onClick={() => run({ action: 'revoke', id: modal.id, workspaceId })}
                    >
                      Revoke access
                    </Button>
                  </div>
                </>
              )}
              {feedback}
            </div>
          </Modal>
        )}
      </CardContent>
    </Card>
  )
}
