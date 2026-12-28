import { useId } from 'react'
import { Server } from 'lucide-react'
import { grantCommand, type GrantCommand } from '../lib/credentials'
import type { manageGrants } from '../lib/grants'
import { useProject } from './projects'
import {
  CopyField,
  ErrorBanner,
  InspectorSection,
  InspectorShell,
  IntegrationTile,
  KvList,
  KvRow,
  ScopeChip,
} from './integrations-ui'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

export type GrantsState = Awaited<ReturnType<typeof manageGrants>>
export type GrantEntry = GrantsState['entries'][number]

export function McpEndpointBar({ endpoint }: { endpoint: string }) {
  return (
    <div className="grid gap-2.5 rounded-xl border bg-card p-3.5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Server className="size-4 text-agent" aria-hidden />
          <span className="text-[13px] font-semibold">MCP server</span>
        </div>
        <ScopeChip>OAuth 2.1 + API key</ScopeChip>
      </div>
      <CopyField compact label="Endpoint" value={endpoint} />
    </div>
  )
}

export function GrantDetail({
  entry,
  busy,
  error,
  onRequestRevoke,
  onClose,
}: {
  entry: GrantEntry
  busy: boolean
  error: string
  onRequestRevoke: () => void
  onClose: () => void
}) {
  const { account, view } = useProject()
  const projectName = entry.projectId
    ? (view?.projects.find((p) => p.id === entry.projectId)?.name ?? 'Project')
    : 'Entire workspace'
  const date = new Intl.DateTimeFormat('en', {
    timeZone: account.timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  const scopes = entry.scopes.filter((s) => s !== 'offline_access')

  return (
    <InspectorShell
      tile={<IntegrationTile kind={entry.source} />}
      title={entry.name}
      subtitle={entry.source === 'mcp' ? 'MCP OAuth client' : 'API key'}
      onClose={onClose}
      footer={
        <Button
          type="button"
          variant="outline"
          className="w-full text-destructive"
          disabled={busy}
          aria-label={'Revoke ' + entry.name}
          onClick={onRequestRevoke}
        >
          Revoke
        </Button>
      }
    >
      {error && <ErrorBanner message={error} />}
      <InspectorSection title="Access">
        <KvList>
          <KvRow label="Workspace" value={account.active.name} />
          <KvRow label="Project access" value={projectName} />
          <KvRow
            label="Scopes"
            value={
              <span className="inline-flex gap-1">
                {scopes.map((s) => (
                  <Badge
                    key={s}
                    variant="outline"
                    className="rounded bg-muted px-1.5 font-mono text-[11px] font-normal"
                  >
                    {s}
                  </Badge>
                ))}
              </span>
            }
          />
          <KvRow
            label="Last used"
            value={entry.lastUsedAt ? date.format(entry.lastUsedAt) : 'Never used'}
          />
        </KvList>
      </InspectorSection>
      <p className="text-xs leading-relaxed text-subtle">
        Actions made with this credential act as you in {account.active.name} and appear in the
        activity log as <strong className="font-medium text-foreground">{account.name}</strong> via{' '}
        <strong className="font-medium text-foreground">{entry.name}</strong>.
      </p>
    </InspectorShell>
  )
}

export function GrantForm({
  busy,
  error,
  onSubmit,
  onError,
  onCancel,
  onClose,
}: {
  busy: boolean
  error: string
  onSubmit: (command: GrantCommand) => Promise<void>
  onError: (message: string) => void
  onCancel: () => void
  onClose: () => void
}) {
  const { account, view } = useProject()
  const workspaceId = account.active.id
  const formId = useId()
  const projectItems = [
    { value: '', label: 'Entire workspace' },
    ...(view?.projects.map((p) => ({ value: p.id, label: p.name })) ?? []),
  ]

  return (
    <InspectorShell
      tile={<IntegrationTile kind="api_key" />}
      title="New API key"
      subtitle={`Acts as you in ${account.active.name}`}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            Create key
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="grid gap-4 text-sm"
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
          if (parsed.success) void onSubmit(parsed.data)
          else onError('Enter a name and select at least one scope.')
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="key-name">Key name</Label>
          <Input id="key-name" name="name" required maxLength={32} placeholder="CI pipeline" />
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
        {error && <ErrorBanner message={error} />}
      </form>
    </InspectorShell>
  )
}

export function ApiKeySecretModal({ secret, onClose }: { secret: string; onClose: () => void }) {
  return (
    <Modal title="Save your API key" onClose={onClose}>
      <div className="grid gap-4 p-5 text-sm">
        <p>Copy this key now. You won’t be able to see it again.</p>
        <CopyField label="API key" value={secret} />
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  )
}

export function RevokeGrantModal({
  entry,
  workspaceName,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  entry: GrantEntry
  workspaceName: string
  busy: boolean
  error: string
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal
      title="Revoke access?"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <div className="grid gap-4 p-5 text-sm">
        <p className="wrap-anywhere">
          {entry.name} will immediately lose this connection to {workspaceName}.
        </p>
        {error && <ErrorBanner message={error} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={onConfirm}>
            Revoke access
          </Button>
        </div>
      </div>
    </Modal>
  )
}
