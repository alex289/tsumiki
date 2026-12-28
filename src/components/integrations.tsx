import { Link, useHydrated, useSearch } from '@tanstack/react-router'
import { useCallback, useEffect, useState } from 'react'
import {
  BellRing,
  CalendarDays,
  ChevronRight,
  LayoutGrid,
  Plus,
  RefreshCw,
  Server,
} from 'lucide-react'
import { useProject } from './projects'
import { useNow } from './use-now'
import {
  ApiKeySecretModal,
  GrantDetail,
  GrantForm,
  McpEndpointBar,
  RevokeGrantModal,
  type GrantEntry,
  type GrantsState,
} from './agent-access'
import {
  ConnectorDetail,
  ConnectorForm,
  WebhookSecretModal,
  connectorStatus,
  type ConnectorEntry,
} from './connectors'
import {
  DestinationDetail,
  DestinationForm,
  type DestinationEntries,
  type DestinationEntry,
} from './destinations'
import {
  ErrorBanner,
  InspectorSection,
  InspectorShell,
  IntegrationGroup,
  IntegrationRow,
  IntegrationTile,
  formatShortTimestamp,
  type IntegrationKind,
} from './integrations-ui'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { ListSkeleton } from './ui/skeleton'
import { manageConnectors } from '../lib/connector-api'
import { manageGrants } from '../lib/grants'
import { manageDestinations } from '../lib/notification-api'
import { connectorCommand, providerNames, providers, type Provider } from '../lib/connectors'
import type { GrantCommand } from '../lib/credentials'
import { channelLabels, type DestinationCommand } from '../lib/notifications'
import { cn } from '../lib/utils'

type Category = 'all' | 'sync' | 'notify' | 'agents'

type PanelState =
  | null
  | { kind: 'pick'; scope: Category }
  | { kind: 'view-connector'; id: string }
  | { kind: 'edit-connector'; provider: Provider; id?: string }
  | { kind: 'view-destination'; id: string }
  | { kind: 'edit-destination'; channel?: DestinationEntry['channel']; id?: string }
  | { kind: 'view-grant'; id: string }
  | { kind: 'new-grant' }

type FailingItem =
  | { kind: 'connector'; id: string; name: string; error: string }
  | { kind: 'destination'; id: string; name: string; error: string }

const categoryMeta: Record<Category, { title: string; description: string; addLabel: string }> = {
  all: {
    title: 'All integrations',
    description: 'Configured syncs, notification channels, and agent connections.',
    addLabel: 'Add integration',
  },
  sync: {
    title: 'Issue sync',
    description:
      'Sync issues into Tsumiki. The source manages titles, descriptions, statuses and source labels.',
    addLabel: 'Add connector',
  },
  notify: {
    title: 'Notifications',
    description:
      'Personal destinations follow your notification settings across workspaces. Shared destinations use their own event filters.',
    addLabel: 'Add destination',
  },
  agents: {
    title: 'Agents & API',
    description: 'Connect via OAuth or an API key. Agents act as you in this workspace.',
    addLabel: 'New API key',
  },
}

export function IntegrationsHub() {
  const hydrated = useHydrated()
  const { account, view, createProject } = useProject()
  const { project } = useSearch({ from: '__root__' })
  const now = useNow()
  const workspaceId = account.active.id
  const isAdmin = account.active.role === 'owner' || account.active.role === 'admin'
  const hasProjects = (view?.projects.length ?? 0) > 0

  const [category, setCategory] = useState<Category>('all')
  const [panel, setPanel] = useState<PanelState>(null)

  const [grants, setGrants] = useState<GrantsState>()
  const [destinations, setDestinations] = useState<DestinationEntries>()
  const [connectors, setConnectors] = useState<ConnectorEntry[]>()

  const [loadError, setLoadError] = useState('')
  const [panelError, setPanelError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const [apiKeySecret, setApiKeySecret] = useState<string>()
  const [revokeTarget, setRevokeTarget] = useState<GrantEntry>()
  const [webhookKey, setWebhookKey] = useState<{ url: string; secret: string }>()

  useEffect(() => {
    let active = true
    manageGrants({ data: { action: 'list', workspaceId } }).then(
      (result) => {
        if (active) setGrants(result)
      },
      () => {
        if (active) setLoadError('Could not load connections.')
      },
    )
    manageDestinations({ data: { workspaceId, action: 'list' } }).then(
      (result) => {
        if (!active) return
        if (result.entries) setDestinations(result.entries)
        else setLoadError(result.error)
      },
      () => {
        if (active) setLoadError('Could not load destinations.')
      },
    )
    if (isAdmin) {
      manageConnectors({ data: { workspaceId, action: 'list' } }).then(
        (result) => {
          if (!active) return
          if ('entries' in result) setConnectors(result.entries)
          else setLoadError(result.error)
        },
        () => {
          if (active) setLoadError('Could not load connectors.')
        },
      )
    }
    return () => {
      active = false
    }
  }, [workspaceId, isAdmin, view])

  const closePanel = useCallback(() => {
    if (busy) return
    setPanel(null)
    setPanelError('')
  }, [busy])

  function openPanel(next: PanelState) {
    if (busy) return
    setPanel(next)
    setPanelError('')
    setNotice('')
  }

  async function runGrant(data: GrantCommand) {
    setBusy(true)
    setPanelError('')
    setNotice('')
    const previousIds = new Set(grants?.entries.map((e) => e.id) ?? [])
    try {
      const result = await manageGrants({ data })
      setGrants(result)
      if (result.secret) {
        setApiKeySecret(result.secret)
        const created = result.entries.find((e) => !previousIds.has(e.id))
        setPanel(created ? { kind: 'view-grant', id: created.id } : null)
      } else if (data.action === 'revoke') {
        setRevokeTarget(undefined)
        setPanel(null)
      }
    } catch {
      setPanelError('Could not update access. Check your workspace and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function runDestination(data: DestinationCommand) {
    setBusy(true)
    setPanelError('')
    setNotice('')
    const previousIds = new Set(destinations?.map((e) => e.id) ?? [])
    try {
      const result = await manageDestinations({ data })
      if (!result.entries) {
        setPanelError(result.error)
        return
      }
      setDestinations(result.entries)
      if (data.action === 'remove') {
        setPanel(null)
        setNotice('Destination removed.')
      } else if (data.action === 'test') {
        setNotice('Test message sent.')
      } else {
        const targetId =
          data.action === 'update'
            ? data.id
            : result.entries.find((e) => !previousIds.has(e.id))?.id
        setPanel(targetId ? { kind: 'view-destination', id: targetId } : null)
        setNotice('Destination saved.')
      }
    } catch {
      setPanelError('Could not update destinations.')
    } finally {
      setBusy(false)
    }
  }

  async function runConnector(input: object) {
    const parsed = connectorCommand.safeParse({ ...input, workspaceId })
    if (!parsed.success) {
      setPanelError('Check the token, project, polling interval and mappings.')
      return
    }
    setPanelError('')
    setNotice('')
    setBusy(true)
    try {
      const result = await manageConnectors({ data: parsed.data })
      if ('error' in result) {
        setPanelError(result.error)
        return
      }
      setConnectors(result.entries)
      const targetId =
        result.changedId ??
        ('id' in parsed.data && typeof parsed.data.id === 'string' ? parsed.data.id : undefined)
      if (targetId && result.entries.some((row) => row.id === targetId)) {
        setPanel({ kind: 'view-connector', id: targetId })
      } else {
        setPanel(null)
      }
      const url = result.entries.find((row) => row.id === result.changedId)?.webhookUrl
      if (result.webhookKey && url) setWebhookKey({ url, secret: result.webhookKey })
    } catch {
      setPanelError('Could not update connectors.')
    } finally {
      setBusy(false)
    }
  }

  const loaded =
    grants !== undefined && destinations !== undefined && (!isAdmin || connectors !== undefined)
  const connectorList = isAdmin ? (connectors ?? []) : []
  const destinationList = destinations ?? []
  const grantList = grants?.entries ?? []

  const personalDestinations = destinationList.filter((d) => d.scope === 'personal')
  const sharedDestinations = destinationList.filter((d) => d.scope !== 'personal')

  const failingConnectors: FailingItem[] = isAdmin
    ? connectorList
        .filter((c) => c.connected && c.lastError)
        .map((c) => ({
          kind: 'connector',
          id: c.id,
          name: c.remote,
          error: c.lastError!,
        }))
    : []
  const failingDestinations: FailingItem[] = destinationList
    .filter((d) => d.lastError)
    .map((d) => ({
      kind: 'destination',
      id: d.id,
      name: d.name,
      error: d.lastError!,
    }))
  const allFailing: FailingItem[] = [...failingConnectors, ...failingDestinations]

  const visibleFailing =
    category === 'all'
      ? allFailing
      : category === 'sync'
        ? failingConnectors
        : category === 'notify'
          ? failingDestinations
          : []

  const totalCount =
    (isAdmin ? connectorList.length : 0) + destinationList.length + grantList.length

  const railItems: Array<{
    id: Category
    label: string
    icon: typeof LayoutGrid
    count: number
    hasError?: boolean
  }> = [
    {
      id: 'all',
      label: 'All',
      icon: LayoutGrid,
      count: totalCount,
      hasError: allFailing.length > 0,
    },
    ...(isAdmin
      ? [
          {
            id: 'sync' as const,
            label: 'Issue sync',
            icon: RefreshCw,
            count: connectorList.length,
            hasError: failingConnectors.length > 0,
          },
        ]
      : []),
    {
      id: 'notify',
      label: 'Notifications',
      icon: BellRing,
      count: destinationList.length,
      hasError: failingDestinations.length > 0,
    },
    {
      id: 'agents',
      label: 'Agents & API',
      icon: Server,
      count: grantList.length,
    },
  ]

  const effectiveCategory: Category = !isAdmin && category === 'sync' ? 'all' : category
  const meta = categoryMeta[effectiveCategory]

  function projectName(projectId: string | null | undefined) {
    if (!projectId) return 'Project'
    return view?.projects.find((p) => p.id === projectId)?.name ?? 'Project'
  }

  function handlePrimaryAdd() {
    if (effectiveCategory === 'agents') {
      openPanel({ kind: 'new-grant' })
    } else {
      openPanel({ kind: 'pick', scope: effectiveCategory })
    }
  }

  function renderConnectorRow(entry: ConnectorEntry) {
    const status = connectorStatus(entry)
    const ts = formatShortTimestamp(entry.lastSyncAt, account.timeZone, now)
    const parts = [providerNames[entry.provider], `→ ${projectName(entry.projectId)}`]
    if (entry.connected) {
      if (entry.provider === 'github') {
        parts.push(entry.webhook ? 'Webhook on' : `Every ${entry.intervalMinutes}m`)
      } else {
        if (entry.process) parts.push(entry.process)
        if (entry.assignedToMe) parts.push('Assigned to me')
      }
    }
    const selected =
      (panel?.kind === 'view-connector' || panel?.kind === 'edit-connector') &&
      panel.id === entry.id
    return (
      <IntegrationRow
        key={entry.id}
        kind={entry.provider}
        name={entry.remote}
        mono
        subtitle={parts.join(' · ')}
        status={status}
        time={ts.label || (entry.connected ? 'Never synced' : undefined)}
        timeTitle={ts.title}
        selected={selected}
        onClick={() => openPanel({ kind: 'view-connector', id: entry.id })}
      />
    )
  }

  function renderDestinationRow(entry: DestinationEntry) {
    const ts = formatShortTimestamp(entry.lastSentAt, account.timeZone, now)
    const scopeText =
      entry.scope === 'personal'
        ? 'Personal'
        : entry.scope === 'workspace'
          ? account.active.name
          : projectName(entry.projectId)
    const subtitleParts = [scopeText, channelLabels[entry.channel], entry.hint]
    if (entry.scope !== 'personal') {
      subtitleParts.push(entry.events.length === 1 ? '1 event' : `${entry.events.length} events`)
    }
    const selected =
      (panel?.kind === 'view-destination' || panel?.kind === 'edit-destination') &&
      panel.id === entry.id
    return (
      <IntegrationRow
        key={entry.id}
        kind={entry.channel}
        name={entry.name}
        subtitle={subtitleParts.join(' · ')}
        status={
          entry.lastError ? { tone: 'error', label: 'Failed' } : { tone: 'ok', label: 'Active' }
        }
        time={ts.label}
        timeTitle={ts.title}
        selected={selected}
        onClick={() => openPanel({ kind: 'view-destination', id: entry.id })}
      />
    )
  }

  function renderGrantRow(entry: GrantEntry) {
    const ts = formatShortTimestamp(entry.lastUsedAt, account.timeZone, now)
    const scopes = entry.scopes.filter((s) => s !== 'offline_access')
    const subtitle = `${entry.source === 'mcp' ? 'OAuth' : 'API key'} · ${
      entry.projectId ? projectName(entry.projectId) : 'Entire workspace'
    }`
    const selected = panel?.kind === 'view-grant' && panel.id === entry.id
    return (
      <IntegrationRow
        key={entry.id}
        kind={entry.source}
        name={entry.name}
        subtitle={subtitle}
        badges={scopes.map((s) => (
          <Badge
            key={s}
            variant="outline"
            className="rounded bg-muted px-1.5 font-mono text-[11px] font-normal"
          >
            {s}
          </Badge>
        ))}
        status={
          entry.lastUsedAt ? { tone: 'ok', label: 'Active' } : { tone: 'muted', label: 'Unused' }
        }
        time={ts.label || 'Never used'}
        timeTitle={ts.title}
        selected={selected}
        onClick={() => openPanel({ kind: 'view-grant', id: entry.id })}
      />
    )
  }

  function renderInspector() {
    if (!panel) return null

    if (panel.kind === 'pick') {
      const showSync = isAdmin && (panel.scope === 'all' || panel.scope === 'sync')
      const showNotify = panel.scope === 'all' || panel.scope === 'notify'
      const showAgents = panel.scope === 'all' || panel.scope === 'agents'
      const pickTitle = categoryMeta[panel.scope].addLabel
      return (
        <InspectorShell
          title={pickTitle}
          subtitle="Choose a provider to configure"
          onClose={closePanel}
        >
          {showSync && (
            <InspectorSection title="Issue sync">
              {!hasProjects && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-xs text-subtle">
                  <span>Create a project first to import issues.</span>
                  <Button type="button" size="xs" variant="outline" onClick={createProject}>
                    Create project
                  </Button>
                </div>
              )}
              <div className="grid gap-1.5">
                {providers.map((provider) => (
                  <PickerOption
                    key={provider}
                    kind={provider}
                    title={providerNames[provider]}
                    description={
                      provider === 'github'
                        ? 'Sync issues and milestones from a repository'
                        : 'Import work items with process mapping'
                    }
                    disabled={!hasProjects}
                    onClick={() => openPanel({ kind: 'edit-connector', provider })}
                  />
                ))}
              </div>
            </InspectorSection>
          )}
          {showNotify && (
            <InspectorSection title="Notification delivery">
              <div className="grid gap-1.5">
                <PickerOption
                  kind="discord"
                  title="Discord"
                  description="Channel webhook, personal or shared"
                  onClick={() => openPanel({ kind: 'edit-destination', channel: 'discord' })}
                />
                <PickerOption
                  kind="signal"
                  title="Signal"
                  description="Via self-hosted signal-cli-rest-api"
                  onClick={() => openPanel({ kind: 'edit-destination', channel: 'signal' })}
                />
                <PickerOption
                  kind="webhook"
                  title="Outgoing webhook"
                  description="Signed JSON events to any HTTPS endpoint"
                  onClick={() => openPanel({ kind: 'edit-destination', channel: 'webhook' })}
                />
              </div>
            </InspectorSection>
          )}
          {showAgents && (
            <InspectorSection title="Agents & API">
              <div className="grid gap-1.5">
                <PickerOption
                  kind="api_key"
                  title="API key"
                  description="Scoped read/write token for CI and scripts"
                  onClick={() => openPanel({ kind: 'new-grant' })}
                />
              </div>
            </InspectorSection>
          )}
        </InspectorShell>
      )
    }

    if (panel.kind === 'view-connector') {
      const entry = connectorList.find((c) => c.id === panel.id)
      if (!entry) return null
      return (
        <ConnectorDetail
          key={entry.id}
          entry={entry}
          busy={busy}
          error={panelError}
          onSync={() => void runConnector({ action: 'sync', id: entry.id })}
          onEdit={() =>
            openPanel({ kind: 'edit-connector', provider: entry.provider, id: entry.id })
          }
          onDisconnect={() => void runConnector({ action: 'disconnect', id: entry.id })}
          onClose={closePanel}
        />
      )
    }

    if (panel.kind === 'edit-connector') {
      const entry = panel.id ? connectorList.find((c) => c.id === panel.id) : undefined
      return (
        <ConnectorForm
          key={`${panel.provider}-${panel.id ?? 'new'}`}
          provider={panel.provider}
          entry={entry}
          busy={busy}
          error={panelError}
          onSubmit={runConnector}
          onDisconnect={
            entry?.connected
              ? () => void runConnector({ action: 'disconnect', id: entry.id })
              : undefined
          }
          onCancel={() =>
            entry
              ? openPanel({ kind: 'view-connector', id: entry.id })
              : openPanel({ kind: 'pick', scope: effectiveCategory })
          }
          onClose={closePanel}
        />
      )
    }

    if (panel.kind === 'view-destination') {
      const entry = destinationList.find((d) => d.id === panel.id)
      if (!entry) return null
      return (
        <DestinationDetail
          key={entry.id}
          entry={entry}
          busy={busy}
          error={panelError}
          notice={notice}
          onTest={() => void runDestination({ action: 'test', workspaceId, id: entry.id })}
          onEdit={() => openPanel({ kind: 'edit-destination', id: entry.id })}
          onRemove={() => void runDestination({ action: 'remove', workspaceId, id: entry.id })}
          onClose={closePanel}
        />
      )
    }

    if (panel.kind === 'edit-destination') {
      const entry = panel.id ? destinationList.find((d) => d.id === panel.id) : undefined
      return (
        <DestinationForm
          key={`${panel.channel ?? 'edit'}-${panel.id ?? 'new'}`}
          entry={entry}
          initialChannel={panel.channel}
          busy={busy}
          error={panelError}
          onSubmit={runDestination}
          onError={setPanelError}
          onRemove={
            entry
              ? () => void runDestination({ action: 'remove', workspaceId, id: entry.id })
              : undefined
          }
          onCancel={() =>
            entry
              ? openPanel({ kind: 'view-destination', id: entry.id })
              : openPanel({ kind: 'pick', scope: effectiveCategory })
          }
          onClose={closePanel}
        />
      )
    }

    if (panel.kind === 'view-grant') {
      const entry = grantList.find((g) => g.id === panel.id)
      if (!entry) return null
      return (
        <GrantDetail
          key={entry.id}
          entry={entry}
          busy={busy}
          error={panelError}
          onRequestRevoke={() => {
            setPanelError('')
            setRevokeTarget(entry)
          }}
          onClose={closePanel}
        />
      )
    }

    if (panel.kind === 'new-grant') {
      return (
        <GrantForm
          busy={busy}
          error={panelError}
          onSubmit={runGrant}
          onError={setPanelError}
          onCancel={closePanel}
          onClose={closePanel}
        />
      )
    }

    return null
  }

  return (
    <div className="flex min-h-[calc(100dvh-53px)] flex-col min-[900px]:flex-row">
      <nav
        aria-label="Integration categories"
        className="flex shrink-0 items-center gap-1 overflow-x-auto border-b bg-muted/40 px-3 py-2 min-[900px]:w-52 min-[900px]:flex-col min-[900px]:items-stretch min-[900px]:border-r min-[900px]:border-b-0 min-[900px]:p-3"
      >
        <p className="hidden px-2 pt-1 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase min-[900px]:block">
          Categories
        </p>
        {railItems.map((item) => {
          const Icon = item.icon
          const active = effectiveCategory === item.id
          return (
            <button
              key={item.id}
              type="button"
              disabled={!hydrated}
              aria-current={active ? 'true' : undefined}
              onClick={() => setCategory(item.id)}
              className={cn(
                'flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors',
                active
                  ? 'bg-card text-foreground shadow-xs ring-1 ring-border'
                  : 'text-subtle hover:bg-accent hover:text-foreground',
              )}
            >
              <Icon className="size-3.5 shrink-0 opacity-80" aria-hidden />
              <span>{item.label}</span>
              <span className="ml-auto inline-flex items-center gap-1.5 pl-2 text-xs text-muted-foreground tabular-nums">
                {item.hasError && (
                  <span
                    aria-label="Has errors"
                    className="size-1.5 shrink-0 rounded-full bg-destructive"
                  />
                )}
                {loaded ? item.count : '–'}
              </span>
            </button>
          )
        })}
        <div className="mt-auto hidden border-t pt-3 min-[900px]:block">
          <Link
            to="/settings"
            search={{ project }}
            className="grid gap-0.5 rounded-lg p-2 text-xs text-subtle transition-colors hover:bg-accent hover:text-foreground"
          >
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <CalendarDays className="size-3.5 text-muted-foreground" aria-hidden />
              Calendar ICS
            </span>
            <span>Personal feed lives in Account settings.</span>
          </Link>
        </div>
      </nav>

      <div className="@container/main min-w-0 flex-1 p-4 md:p-6">
        <div className="grid gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                {meta.title}
              </h2>
              <p className="mt-0.5 text-[13px] text-subtle">{meta.description}</p>
            </div>
            <Button disabled={!loaded || busy} onClick={handlePrimaryAdd}>
              <Plus className="size-4" />
              {meta.addLabel}
            </Button>
          </div>

          {loadError && <ErrorBanner message={loadError} />}
          {!panel && notice && (
            <output className="rounded-lg border bg-card px-3.5 py-2 text-xs text-foreground shadow-xs">
              {notice}
            </output>
          )}

          {visibleFailing.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = visibleFailing[0]
                if (first.kind === 'connector') {
                  openPanel({ kind: 'view-connector', id: first.id })
                } else {
                  openPanel({ kind: 'view-destination', id: first.id })
                }
              }}
              className="flex items-center gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2 text-left text-xs transition-colors hover:border-destructive/50"
            >
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-destructive" />
              <span className="shrink-0 font-semibold text-destructive">
                {visibleFailing.length === 1
                  ? visibleFailing[0].kind === 'connector'
                    ? '1 sync failing'
                    : '1 delivery failing'
                  : `${visibleFailing.length} integrations failing`}
              </span>
              <span className="min-w-0 flex-1 truncate text-subtle">
                <span className="font-mono text-foreground">{visibleFailing[0].name}</span> —{' '}
                {visibleFailing[0].error}
              </span>
              <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-destructive">
                Inspect
                <ChevronRight className="size-3.5" aria-hidden />
              </span>
            </button>
          )}

          {!loaded ? (
            <ListSkeleton label="Loading integrations…" />
          ) : (
            <div className="grid gap-4">
              {isAdmin && (effectiveCategory === 'all' || effectiveCategory === 'sync') && (
                <>
                  {view && !hasProjects && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-[13px] shadow-xs">
                      <span className="text-subtle">Choose a home for imported issues.</span>
                      <Button variant="outline" size="sm" onClick={createProject}>
                        Create project
                      </Button>
                    </div>
                  )}
                  <IntegrationGroup
                    title="Issue sync"
                    count={connectorList.length}
                    scope="Workspace admins"
                    adminScope
                    action={
                      effectiveCategory === 'all' && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={busy || !hasProjects}
                          onClick={() => openPanel({ kind: 'pick', scope: 'sync' })}
                        >
                          <Plus className="size-3" />
                          Add connector
                        </Button>
                      )
                    }
                  >
                    {connectorList.length ? (
                      connectorList.map(renderConnectorRow)
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-[13px] text-subtle">
                        <span>
                          No connectors configured. Import issues from GitHub or Azure DevOps.
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {providers.map((provider) => (
                            <Button
                              key={provider}
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy || !hasProjects}
                              onClick={() => openPanel({ kind: 'edit-connector', provider })}
                            >
                              Connect {providerNames[provider]}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )}
                  </IntegrationGroup>
                </>
              )}

              {(effectiveCategory === 'all' || effectiveCategory === 'notify') &&
                (effectiveCategory === 'notify' ? (
                  <>
                    {isAdmin && (
                      <IntegrationGroup
                        title="Shared channels"
                        count={sharedDestinations.length}
                        scope="Workspace & projects"
                        adminScope
                      >
                        {sharedDestinations.length ? (
                          sharedDestinations.map(renderDestinationRow)
                        ) : (
                          <p className="px-4 py-3.5 text-[13px] text-subtle">
                            No shared workspace or project channels yet.
                          </p>
                        )}
                      </IntegrationGroup>
                    )}
                    <IntegrationGroup
                      title="Personal channels"
                      count={personalDestinations.length}
                      scope="Personal · All workspaces"
                    >
                      {personalDestinations.length ? (
                        personalDestinations.map(renderDestinationRow)
                      ) : (
                        <p className="px-4 py-3.5 text-[13px] text-subtle">
                          No personal destinations yet. Personal channels follow your notification
                          settings across workspaces.
                        </p>
                      )}
                    </IntegrationGroup>
                  </>
                ) : (
                  <IntegrationGroup
                    title="Notification channels"
                    count={destinationList.length}
                    scope={isAdmin ? 'Personal & shared' : 'Personal · All workspaces'}
                    action={
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={busy}
                        onClick={() => openPanel({ kind: 'pick', scope: 'notify' })}
                      >
                        <Plus className="size-3" />
                        Add destination
                      </Button>
                    }
                  >
                    {destinationList.length ? (
                      [...sharedDestinations, ...personalDestinations].map(renderDestinationRow)
                    ) : (
                      <p className="px-4 py-3.5 text-[13px] text-subtle">
                        No notification destinations configured. Send alerts to Discord, Signal, or
                        an outgoing webhook.
                      </p>
                    )}
                  </IntegrationGroup>
                ))}

              {(effectiveCategory === 'all' || effectiveCategory === 'agents') && (
                <>
                  {grants && <McpEndpointBar endpoint={grants.endpoint} />}
                  <IntegrationGroup
                    title="Agents & API"
                    count={grantList.length}
                    scope={`Personal · ${account.active.name}`}
                    action={
                      effectiveCategory === 'all' && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={busy}
                          onClick={() => openPanel({ kind: 'new-grant' })}
                        >
                          <Plus className="size-3" />
                          New API key
                        </Button>
                      )
                    }
                  >
                    {grantList.length ? (
                      grantList.map(renderGrantRow)
                    ) : (
                      <p className="px-4 py-3.5 text-[13px] text-subtle">
                        No connections in this workspace.
                      </p>
                    )}
                  </IntegrationGroup>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {renderInspector()}

      {apiKeySecret && (
        <ApiKeySecretModal secret={apiKeySecret} onClose={() => setApiKeySecret(undefined)} />
      )}
      {revokeTarget && (
        <RevokeGrantModal
          entry={revokeTarget}
          workspaceName={account.active.name}
          busy={busy}
          error={panelError}
          onConfirm={() => void runGrant({ action: 'revoke', id: revokeTarget.id, workspaceId })}
          onClose={() => {
            setRevokeTarget(undefined)
            setPanelError('')
          }}
        />
      )}
      {webhookKey && (
        <WebhookSecretModal
          url={webhookKey.url}
          secret={webhookKey.secret}
          onClose={() => setWebhookKey(undefined)}
        />
      )}
    </div>
  )
}

function PickerOption({
  kind,
  title,
  description,
  disabled,
  onClick,
}: {
  kind: IntegrationKind
  title: string
  description: string
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-lg border bg-background px-3 py-2.5 text-left transition-colors hover:border-brand/50 hover:bg-brand/8 disabled:pointer-events-none disabled:opacity-50"
    >
      <IntegrationTile kind={kind} />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-foreground">{title}</span>
        <span className="block text-xs text-subtle">{description}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}
