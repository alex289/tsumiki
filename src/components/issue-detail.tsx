import { providerNames } from '../lib/connectors'
import { Backlinks } from './backlinks'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { Check, Link2, Trash2 } from 'lucide-react'
import { Button } from './ui/button'
import { DetailSkeleton } from './ui/skeleton'
import { useProject } from './projects'
import { Description } from './description'
import type { Issue } from './issue-form'
import { useItemActions, useItems } from './item-actions'
import { Activity } from './activity'
import { IssueProperties } from './properties'
import { Relations } from './relations'
import { cn } from '../lib/utils'

function Source({ issue, page }: { issue: Issue; page?: boolean }) {
  const { account, view, send } = useProject()
  const { closeDetails } = useItemActions()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { external } = issue
  if (!external) return null
  async function remove() {
    if (
      !window.confirm(
        'Delete ' +
          issue.key +
          ' with its comments and history? It stays in ' +
          providerNames[external!.provider] +
          ' and is imported again if it is assigned back to the owner of the access token.',
      )
    )
      return
    setBusy(true)
    setError('')
    try {
      const projectId = issue.projectId!
      await send({ action: 'deleteIssue', projectId, issueId: issue.id })
      if (page) await navigate({ to: '/issues', search: { project: projectId }, replace: true })
      else closeDetails()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the issue.')
      setBusy(false)
    }
  }
  return (
    <section
      aria-label="Source"
      className="space-y-1 rounded-lg border bg-muted/60 p-3 text-[13px]"
    >
      <a
        className="text-brand font-medium hover:underline wrap-anywhere"
        href={external.url}
        target="_blank"
        rel="noopener noreferrer"
      >
        {providerNames[external.provider]} · {external.remote} #{external.number} ↗
      </a>
      <p>
        {external.state}
        {(!external.connected || external.missing) && ' · No longer syncing'}
      </p>
      <p className="text-xs text-muted-foreground">
        {external.assignees.length > 0 && (
          <>
            Assigned at source to {external.assignees.join(', ')}
            <br />
          </>
        )}
        Last sync {external.lastSyncAt.toLocaleString('en-US', { timeZone: account.timeZone })}
      </p>
      {external.handedOver && view?.canManage && (
        <Button variant="outline" size="sm" className="mt-2" disabled={busy} onClick={remove}>
          <Trash2 />
          Delete issue
        </Button>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

export function IssueDetail({ issueId }: { issueId: string }) {
  const { view, account } = useProject()
  const [copy, setCopy] = useState('Copy link')
  const item = view?.issues.find((i) => i.id === issueId)
  const project = view?.current
  useItems(view?.issues, view?.statuses, view?.labels, project?.effortMode)
  if (!view) return <DetailSkeleton label="Loading issue…" />
  if (!item || !project)
    return (
      <div className="p-6">
        Issue unavailable in this project.{' '}
        <Link className="underline" to="/issues">
          Back to issues
        </Link>
      </div>
    )
  const name = (id: string | null) =>
    account.members.find((m) => m.userId === id)?.name ?? 'a former member'
  const date = new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: account.timeZone,
  })
  return (
    <>
      <header className="flex min-h-[52px] items-center gap-3 border-b px-4 py-2 text-[13px] md:px-5">
        <Link
          to="/board"
          search={{ project: project.id }}
          className="max-w-48 truncate text-subtle hover:underline"
        >
          {project.name}
        </Link>
        <span className="text-divider">/</span>
        <Link to="/issues" search={{ project: project.id }} className="text-subtle hover:underline">
          Issues
        </Link>
        <span className="text-divider">/</span>
        <span className="font-mono">{item.key}</span>
        <Button
          variant="outline"
          className="ml-auto"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(location.href)
              setCopy('Copied')
              window.setTimeout(() => setCopy('Copy link'), 2000)
            } catch {
              setCopy('Copy from address bar')
            }
          }}
        >
          {copy === 'Copied' ? <Check /> : <Link2 />}
          {copy}
        </Button>
      </header>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_340px]">
        <article className="@container min-w-0 px-5 py-5 md:py-6">
          {/* With enough room, the activity stands next to the text instead of below it. */}
          <div className="grid max-w-[860px] gap-x-8 gap-y-6 *:min-w-0 @min-[76rem]:max-w-none @min-[76rem]:grid-cols-[minmax(0,860px)_minmax(22rem,860px)]">
            <div>
              <h1 className="sr-only">{item.title}</h1>
              <IssueTitle issue={item} large />
              <div className="mt-4 text-[15px]">
                <Description issue={item} />
              </div>
              {view.detail?.issueId === issueId && (
                <div className="mt-6">
                  <Relations />
                </div>
              )}
            </div>
            {view.detail?.issueId === issueId && <Activity />}
          </div>
        </article>
        <aside
          aria-label="Issue properties"
          className="grid content-start gap-5 border-t px-5 py-5 lg:min-h-[calc(100dvh-52px)] lg:border-t-0 lg:border-l"
        >
          <Source issue={item} page />
          <IssueProperties issue={item} />
          <Backlinks issue />
          <p className="border-t pt-5 text-xs leading-5 text-muted-foreground">
            Created {date.format(item.createdAt)} by {name(item.createdBy)}
            <br />
            Updated {date.format(item.updatedAt)}
          </p>
        </aside>
      </div>
    </>
  )
}

function IssueTitle({ issue, large }: { issue: Issue; large?: boolean }) {
  const { send } = useProject()
  return (
    <PanelTitle
      key={issue.title}
      title={issue.title}
      large={large}
      readOnly={!!issue.external}
      save={(title) =>
        send({
          action: 'update',
          projectId: issue.projectId!,
          issueId: issue.id,
          fields: { title },
        })
      }
    />
  )
}

// The compact version of an issue for the side panel.
export function IssueSummary({ issueId }: { issueId: string }) {
  const { view } = useProject()
  const item = view?.issues.find((i) => i.id === issueId)
  const project = view?.current
  const own = useMemo(() => (item ? [item] : []), [item])
  useItems(own, view?.statuses, view?.labels, project?.effortMode)
  if (!item || !project)
    return <p className="p-5 text-subtle">This issue is no longer available.</p>
  return (
    <div className="@container grid gap-4 px-5 py-4 *:min-w-0">
      <IssueTitle issue={item} />
      <Source issue={item} />
      <IssueProperties issue={item} />
      <Description issue={item} />
      {view.detail && (
        <>
          <Relations />
          <Backlinks issue />
          <Activity />
        </>
      )}
    </div>
  )
}

export function PanelTitle({
  title,
  readOnly,
  large,
  save,
}: {
  title: string
  readOnly?: boolean
  large?: boolean
  save: (title: string) => Promise<unknown>
}) {
  const [error, setError] = useState('')
  const style = cn(
    'leading-snug font-semibold tracking-[-0.02em] wrap-anywhere',
    large ? 'text-[26px]' : 'text-xl',
  )
  if (readOnly) return <h2 className={style}>{title}</h2>
  return (
    <div>
      <textarea
        aria-label="Title"
        rows={1}
        defaultValue={title}
        className={cn(
          style,
          '-mx-2 block field-sizing-content w-[calc(100%+1rem)] resize-none rounded-md bg-transparent px-2 py-1 transition-colors hover:bg-accent focus:bg-transparent',
        )}
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.currentTarget.value = title
          if ((e.key === 'Enter' && !e.nativeEvent.isComposing) || e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            e.currentTarget.blur()
          }
        }}
        onBlur={async (e) => {
          const next = e.target.value.trim()
          setError('')
          if (!next) e.target.value = title
          else if (next !== title)
            try {
              await save(next)
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not save the title.')
            }
        }}
      />
      {error && (
        <p role="alert" className="mt-2 text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
