import { useId, useState } from 'react'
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

export type GrantAccess = { workspaceIds: string[]; projectId: string }

export function listNames(names: string[]) {
  return new Intl.ListFormat('en').format(names)
}

// Workspaces of a credential, and the project limit, which only exists for a single workspace.
export function AccessFields({
  value: { workspaceIds, projectId },
  onChange,
  required,
}: {
  value: GrantAccess
  onChange: (value: GrantAccess) => void
  required?: string
}) {
  const { account, view } = useProject()
  const fieldId = useId()
  const projectItems = [
    { value: '', label: 'Entire workspace' },
    ...(view?.projects.map((p) => ({ value: p.id, label: p.name })) ?? []),
  ]
  // Only the projects of the active workspace are loaded.
  const limitable = workspaceIds.length === 1 && workspaceIds[0] === account.active.id
  return (
    <>
      {account.workspaces.length > 1 && (
        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-sm font-medium">Workspaces</legend>
          {account.workspaces.map((w) => (
            <Label key={w.id} className="min-w-0 cursor-pointer font-normal">
              <Checkbox
                checked={workspaceIds.includes(w.id)}
                disabled={!!projectId || w.id === required}
                onCheckedChange={(checked) =>
                  onChange({
                    workspaceIds: checked
                      ? [...workspaceIds, w.id]
                      : workspaceIds.filter((id) => id !== w.id),
                    projectId,
                  })
                }
              />
              <span className="truncate">{w.name}</span>
            </Label>
          ))}
          {projectId && (
            <p className="text-xs text-subtle">
              Choose “Entire workspace” below to change the workspaces.
            </p>
          )}
        </fieldset>
      )}
      {limitable && (
        <div className="grid gap-1.5">
          <Label htmlFor={fieldId}>Project access</Label>
          <Select
            value={projectId}
            items={projectItems}
            onValueChange={(value) => onChange({ workspaceIds, projectId: value ?? '' })}
          >
            <SelectTrigger id={fieldId} className="w-full">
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
    </>
  )
}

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
  onEdit,
  onRequestRevoke,
  onClose,
}: {
  entry: GrantEntry
  busy: boolean
  error: string
  onEdit: () => void
  onRequestRevoke: () => void
  onClose: () => void
}) {
  const { account, view } = useProject()
  const projectName = entry.projectId
    ? (view?.projects.find((p) => p.id === entry.projectId)?.name ?? 'Project')
    : entry.workspaces.length > 1
      ? 'All projects'
      : 'Entire workspace'
  const workspaceNames = listNames(entry.workspaces.map((w) => w.name))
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
        <>
          <Button
            type="button"
            variant="outline"
            className="text-destructive"
            disabled={busy}
            aria-label={'Revoke ' + entry.name}
            onClick={onRequestRevoke}
          >
            Revoke
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onEdit}>
            Edit access
          </Button>
        </>
      }
    >
      {error && <ErrorBanner message={error} />}
      <InspectorSection title="Access">
        <KvList>
          <KvRow
            label={entry.workspaces.length > 1 ? 'Workspaces' : 'Workspace'}
            value={workspaceNames}
          />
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
        Actions made with this credential act as you in {workspaceNames} and appear in the activity
        log as <strong className="font-medium text-foreground">{account.name}</strong> via{' '}
        <strong className="font-medium text-foreground">{entry.name}</strong>.
      </p>
    </InspectorShell>
  )
}

export function GrantAccessForm({
  entry,
  busy,
  error,
  onSubmit,
  onCancel,
  onClose,
}: {
  entry: GrantEntry
  busy: boolean
  error: string
  onSubmit: (command: GrantCommand) => Promise<void>
  onCancel: () => void
  onClose: () => void
}) {
  const { account } = useProject()
  const formId = useId()
  const [access, setAccess] = useState<GrantAccess>({
    workspaceIds: entry.workspaces.map((w) => w.id),
    projectId: entry.projectId ?? '',
  })
  return (
    <InspectorShell
      tile={<IntegrationTile kind={entry.source} />}
      title={entry.name}
      subtitle="Edit access"
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={busy || !access.workspaceIds.length}>
            Save
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="grid gap-4 text-sm"
        onSubmit={(event) => {
          event.preventDefault()
          void onSubmit({
            action: 'access',
            workspaceId: account.active.id,
            id: entry.id,
            workspaceIds: access.workspaceIds,
            projectId: access.projectId || undefined,
          })
        }}
      >
        <AccessFields value={access} onChange={setAccess} />
        <p className="text-xs leading-relaxed text-subtle">
          {access.workspaceIds.length
            ? 'Changes apply immediately. The client does not have to reconnect.'
            : 'Select at least one workspace, or revoke the connection instead.'}
        </p>
        {error && <ErrorBanner message={error} />}
      </form>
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
  const { account } = useProject()
  const workspaceId = account.active.id
  const formId = useId()
  const [access, setAccess] = useState<GrantAccess>({
    workspaceIds: [workspaceId],
    projectId: '',
  })

  return (
    <InspectorShell
      tile={<IntegrationTile kind="api_key" />}
      title="New API key"
      subtitle={`Acts as you in ${listNames(
        account.workspaces.filter((w) => access.workspaceIds.includes(w.id)).map((w) => w.name),
      )}`}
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
            workspaceIds: access.workspaceIds,
            projectId: access.projectId || undefined,
          })
          if (parsed.success) void onSubmit(parsed.data)
          else onError('Enter a name and select at least one scope.')
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="key-name">Key name</Label>
          <Input id="key-name" name="name" required maxLength={32} placeholder="CI pipeline" />
        </div>
        {/* The new key should show up in the list of this workspace. */}
        <AccessFields value={access} onChange={setAccess} required={workspaceId} />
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
  busy,
  error,
  onConfirm,
  onClose,
}: {
  entry: GrantEntry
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
          {entry.name} will immediately lose access to{' '}
          {listNames(entry.workspaces.map((w) => w.name))}.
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
