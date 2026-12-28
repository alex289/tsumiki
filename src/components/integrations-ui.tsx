import { useEffect, useId, useState, type ReactNode } from 'react'
import {
  Check,
  Copy,
  KeyRound,
  MessageCircle,
  MessageSquare,
  Server,
  Webhook,
  X,
} from 'lucide-react'
import type { Provider } from '../lib/connectors'
import type { categories } from '../lib/project'
import { cn } from '../lib/utils'

type Category = (typeof categories)[number]
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

export type IntegrationKind = Provider | 'discord' | 'signal' | 'webhook' | 'mcp' | 'api_key'

const providerPaths: Record<Provider, string> = {
  github:
    'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12',
  azure:
    'M0 8.899l2.247-2.966 8.405-3.416V.045l7.37 5.393L2.966 8.36v8.224L0 15.73zm24-4.45v14.652L18.247 24l-9.303-3.056V24l-5.978-7.416 15.057 1.798V5.438z',
}

export function ProviderIcon({
  provider,
  className = 'size-4',
}: {
  provider: Provider
  className?: string
}) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d={providerPaths[provider]} />
    </svg>
  )
}

export function IntegrationTile({
  kind,
  className,
}: {
  kind: IntegrationKind
  className?: string
}) {
  const tone =
    kind === 'github'
      ? 'border-transparent bg-foreground text-background'
      : kind === 'discord' || kind === 'mcp'
        ? 'border-brand/20 bg-brand/12 text-agent'
        : 'border-border bg-muted text-secondary-foreground'
  const icon =
    kind === 'github' || kind === 'azure' ? (
      <ProviderIcon provider={kind} className="size-4" />
    ) : kind === 'discord' ? (
      <MessageSquare className="size-4" />
    ) : kind === 'signal' ? (
      <MessageCircle className="size-4" />
    ) : kind === 'webhook' ? (
      <Webhook className="size-4" />
    ) : kind === 'mcp' ? (
      <Server className="size-4" />
    ) : (
      <KeyRound className="size-4" />
    )
  return (
    <span
      aria-hidden
      className={cn('grid size-8 shrink-0 place-items-center rounded-lg border', tone, className)}
    >
      {icon}
    </span>
  )
}

const categoryDotClasses: Record<Category, string> = {
  Backlog: 'bg-backlog',
  Todo: 'bg-todo',
  'In Progress': 'bg-in-progress',
  Done: 'bg-done',
  Cancelled: 'bg-destructive',
}

export function CategoryDot({ category }: { category: Category }) {
  return (
    <span
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full', categoryDotClasses[category])}
    />
  )
}

export type StatusTone = 'ok' | 'error' | 'syncing' | 'muted'

export function StatusIndicator({ tone, label }: { tone: StatusTone; label: string }) {
  const textClass = {
    ok: 'text-emerald-600 dark:text-emerald-400',
    error: 'text-destructive',
    syncing: 'text-agent',
    muted: 'text-muted-foreground',
  }[tone]
  const dotClass = {
    ok: 'bg-emerald-600 dark:bg-emerald-400',
    error: 'bg-destructive',
    syncing: 'bg-brand motion-safe:animate-pulse',
    muted: 'bg-muted-foreground/70',
  }[tone]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap',
        textClass,
      )}
    >
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', dotClass)} />
      {label}
    </span>
  )
}

export function ScopeChip({ children, admin }: { children: ReactNode; admin?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        admin
          ? 'border-brand/25 bg-brand/10 text-agent'
          : 'border-border bg-muted text-muted-foreground',
      )}
    >
      {children}
    </span>
  )
}

export function CopyField({
  label,
  value,
  compact,
}: {
  label: string
  value: string
  compact?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const id = useId()
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])
  return (
    <div className={cn('grid', compact ? 'gap-1' : 'gap-1.5')}>
      <Label className="text-xs text-subtle" htmlFor={id}>
        {label}
      </Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          className="h-8 bg-muted font-mono text-xs"
          readOnly
          value={value}
          onFocus={(e) => e.target.select()}
        />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                size="icon"
                variant="outline"
                aria-label={'Copy ' + label}
                onClick={() =>
                  navigator.clipboard.writeText(value).then(
                    () => setCopied(true),
                    () => document.getElementById(id)?.focus(),
                  )
                }
              />
            }
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          </TooltipTrigger>
          <TooltipContent>{copied ? 'Copied' : 'Copy ' + label}</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}

export function IntegrationGroup({
  title,
  count,
  scope,
  adminScope,
  action,
  children,
}: {
  title: string
  count: number
  scope?: string
  adminScope?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/50 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="text-[13px] font-semibold text-foreground">{title}</h3>
          <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
        </div>
        <div className="flex items-center gap-2">
          {scope && <ScopeChip admin={adminScope}>{scope}</ScopeChip>}
          {action}
        </div>
      </div>
      <div className="divide-y">{children}</div>
    </section>
  )
}

export function IntegrationRow({
  kind,
  name,
  mono,
  subtitle,
  badges,
  status,
  time,
  timeTitle,
  selected,
  onClick,
}: {
  kind: IntegrationKind
  name: string
  mono?: boolean
  subtitle: string
  badges?: ReactNode
  status: { tone: StatusTone; label: string }
  time?: string
  timeTitle?: string
  selected?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-muted/70 focus-visible:outline-offset-[-2px]',
        selected && 'bg-brand/10 shadow-[inset_2px_0_0_var(--color-brand)] hover:bg-brand/12',
      )}
    >
      <IntegrationTile kind={kind} />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block truncate text-[13px] font-medium text-foreground',
            mono && 'font-mono text-xs',
          )}
        >
          {name}
        </span>
        <span className="block truncate text-xs text-subtle">{subtitle}</span>
      </span>
      <span className="flex shrink-0 items-center gap-3">
        {badges && <span className="hidden items-center gap-1 @md/main:inline-flex">{badges}</span>}
        <StatusIndicator tone={status.tone} label={status.label} />
        {time && (
          <span
            title={timeTitle}
            className="hidden w-24 truncate text-right text-xs text-muted-foreground tabular-nums @lg/main:inline"
          >
            {time}
          </span>
        )}
      </span>
    </button>
  )
}

export function InspectorShell({
  tile,
  title,
  monoTitle,
  subtitle,
  actions,
  footer,
  onClose,
  children,
}: {
  tile?: ReactNode
  title: string
  monoTitle?: boolean
  subtitle?: string
  actions?: ReactNode
  footer?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('[role="dialog"], [role="listbox"], [role="menu"]')) return
      event.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <aside
      aria-label="Integration inspector"
      className="flex flex-col border-l bg-card max-md:fixed max-md:inset-0 max-md:z-30 max-md:border-l-0 md:max-[1099px]:fixed md:max-[1099px]:inset-y-0 md:max-[1099px]:right-0 md:max-[1099px]:z-20 md:max-[1099px]:w-[420px] md:max-[1099px]:shadow-xl min-[1100px]:sticky min-[1100px]:top-0 min-[1100px]:h-[calc(100dvh-53px)] min-[1100px]:w-[clamp(360px,30vw,480px)] min-[1100px]:shrink-0"
    >
      <header className="flex min-h-[52px] shrink-0 items-center gap-2.5 border-b pr-3 pl-4">
        {tile}
        <div className="min-w-0 flex-1">
          <h2
            className={cn(
              'truncate text-[13px] font-semibold text-foreground',
              monoTitle && 'font-mono text-xs',
            )}
          >
            {title}
          </h2>
          {subtitle && <p className="truncate text-xs text-subtle">{subtitle}</p>}
        </div>
        {actions}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close"
                className="max-md:size-10"
                onClick={onClose}
              />
            }
          >
            <X className="size-4" />
          </TooltipTrigger>
          <TooltipContent>Close (Esc)</TooltipContent>
        </Tooltip>
      </header>
      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-4 text-sm">
        {children}
      </div>
      {footer && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-muted/40 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {footer}
        </div>
      )}
    </aside>
  )
}

export function InspectorSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </div>
  )
}

export function KvList({ children }: { children: ReactNode }) {
  return <dl className="divide-y overflow-hidden rounded-lg border bg-background">{children}</dl>
}

export function KvRow({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
      <dt className="shrink-0 text-subtle">{label}</dt>
      <dd
        className={cn(
          'min-w-0 truncate text-right font-medium text-foreground',
          mono && 'font-mono text-[11px]',
        )}
      >
        {value}
      </dd>
    </div>
  )
}

export function ErrorBanner({ title, message }: { title?: string; message: string }) {
  return (
    <div
      role="alert"
      className="grid gap-0.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
    >
      {title && <strong className="font-semibold">{title}</strong>}
      <p className="wrap-anywhere">{message}</p>
    </div>
  )
}

export function formatShortTimestamp(
  date: Date | null | undefined,
  timeZone: string,
  now: Date,
): { label: string; title?: string } {
  if (!date) return { label: '' }
  const full = date.toLocaleString('en-US', {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  const diffMs = now.getTime() - date.getTime()
  const mins = Math.floor(diffMs / 60_000)
  if (diffMs >= -60_000 && mins < 1) return { label: 'Just now', title: full }
  if (mins >= 1 && mins < 60) return { label: `${mins}m ago`, title: full }
  const hours = Math.floor(mins / 60)
  if (hours >= 1 && hours < 24) return { label: `${hours}h ago`, title: full }
  const days = Math.floor(hours / 24)
  if (days === 1) return { label: 'Yesterday', title: full }
  if (days > 1 && days < 7) return { label: `${days}d ago`, title: full }
  return {
    label: date.toLocaleDateString('en-US', {
      timeZone,
      month: 'short',
      day: 'numeric',
    }),
    title: full,
  }
}
