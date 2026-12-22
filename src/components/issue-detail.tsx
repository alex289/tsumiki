import { providerNames } from '../lib/connectors'
import { Backlinks } from './backlinks'
import { dueLabel } from '../lib/dates'
import { Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { Link2, Pencil } from 'lucide-react'
import { Button } from './ui/button'
import { useProject } from './projects'
import { MarkdownText } from './markdown'
import { IssueForm } from './issue-form'
import { Labels, Avatar, Priority, StatusIcon } from './issue-badges'
import { Activity } from './activity'
import { Relations } from './relations'

function Property({
  name,
  children,
  edit,
}: {
  name: string
  children: ReactNode
  edit?: () => void
}) {
  return (
    <div className="grid grid-cols-[96px_1fr] items-center py-0.5">
      <dt className="text-muted-foreground">{name}</dt>
      <dd>
        {!edit ? (
          <span className="inline-flex gap-2 items-center px-2.5 min-h-8">{children}</span>
        ) : (
          <Button
            aria-label={'Edit ' + name.toLowerCase()}
            variant="ghost"
            className="h-auto min-h-8 whitespace-normal text-left text-[13px] justify-start flex-wrap font-normal max-w-full"
            onClick={edit}
          >
            {children}
          </Button>
        )}
      </dd>
    </div>
  )
}

export function IssueDetail({ issueId }: { issueId: string }) {
  const { view, account } = useProject()
  const [editing, setEditing] = useState(false)
  const [copy, setCopy] = useState('Copy link')
  const item = view?.issues.find((i) => i.id === issueId)
  const project = view?.current
  if (!view) return <output className="block p-5">Loading issue…</output>
  if (!item || !project)
    return (
      <div className="p-6">
        Issue unavailable in this project.{' '}
        <Link className="underline" to="/issues">
          Back to issues
        </Link>
      </div>
    )
  const status = view.statuses.find((s) => s.id === item.statusId)!
  const name = (id: string | null) =>
    id ? (account.members.find((m) => m.userId === id)?.name ?? 'Former member') : undefined
  const date = new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: account.timeZone,
  })
  const edit = () => setEditing(true)
  return (
    <>
      <header className="flex items-center flex-wrap min-h-[63px] gap-3 px-4 md:px-6 border-b py-3.5 text-[13px]">
        <Link
          to="/"
          search={{ project: project.id }}
          className="text-subtle hover:underline max-w-48 truncate"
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
            } catch {
              setCopy('Copy from address bar')
            }
          }}
        >
          <Link2 />
          {copy}
        </Button>
        <Button variant="outline" onClick={edit}>
          <Pencil />
          Edit issue
        </Button>
      </header>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
        <article className="min-w-0 px-5 py-7 md:p-10">
          <div className="mx-auto max-w-[820px]">
            <div className="font-mono text-xs text-muted-foreground">{item.key}</div>
            <h1 className="mt-2 mb-7 text-[26px] font-semibold tracking-[-0.02em] wrap-anywhere">
              {item.title}
            </h1>
            <div className="text-[15px]">
              {item.body ? (
                <MarkdownText targets={view?.targets}>{item.body}</MarkdownText>
              ) : item.external ? null : (
                <Button variant="ghost" onClick={edit}>
                  Add a description…
                </Button>
              )}
            </div>
            {view.detail?.issueId === issueId && (
              <>
                <Relations />
                <Activity />
              </>
            )}
          </div>
        </article>
        <aside
          aria-label="Issue properties"
          className="border-t lg:border-t-0 lg:border-l px-5 py-7 lg:min-h-[calc(100dvh-63px)] text-[13px]"
        >
          {item.external && (
            <section aria-label="Source" className="mb-4 rounded-lg border p-3 space-y-1">
              <a
                className="text-brand font-medium hover:underline wrap-anywhere"
                href={item.external.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {providerNames[item.external.provider]} · {item.external.remote} #
                {item.external.number} ↗
              </a>
              <p>
                {item.external.state}
                {(!item.external.connected || item.external.missing) && ' · No longer syncing'}
              </p>
              <p className="text-xs text-muted-foreground">
                {item.external.assignees.length > 0 && (
                  <>
                    Assigned at source to {item.external.assignees.join(', ')}
                    <br />
                  </>
                )}
                Last sync{' '}
                {item.external.lastSyncAt.toLocaleString('en-US', { timeZone: account.timeZone })}
              </p>
            </section>
          )}
          <dl>
            <Property name="Status" edit={item.external ? undefined : edit}>
              <StatusIcon status={status} />
              {status.name}
            </Property>
            <Property name="Priority" edit={edit}>
              <Priority value={item.priority} />
              {item.priority}
            </Property>
            <Property name="Effort" edit={edit}>
              {item.effort
                ? project.effortMode === 'sizes'
                  ? item.effort
                  : item.effort + (item.effort === '1' ? ' point' : ' points')
                : 'None'}
            </Property>
            <Property name="Due date" edit={item.external?.sourceDueAt ? undefined : edit}>
              {dueLabel(item, account.timeZone) || 'None'}
            </Property>
            <Property name="Reminders" edit={edit}>
              {item.reminders.length ? item.reminders.length + ' · Only you' : 'None'}
            </Property>
            <Property name="Assignee" edit={item.external?.assignees.length ? undefined : edit}>
              <Avatar id={item.assigneeId} />
              {name(item.assigneeId) ?? (item.external?.assignees.join(', ') || 'Unassigned')}
            </Property>
            <Property name="Labels" edit={edit}>
              {item.labelIds.length || item.external?.labels.length ? (
                <Labels issue={item} />
              ) : (
                'None'
              )}
            </Property>
            <div className="grid grid-cols-[96px_1fr] items-center py-2">
              <dt className="text-muted-foreground">Project</dt>
              <dd className="px-2.5 truncate">
                <Link className="hover:underline" to="/" search={{ project: project.id }}>
                  {project.name}
                </Link>
              </dd>
            </div>
          </dl>
          <Backlinks issue />
          <p className="mt-8 text-xs leading-5 text-muted-foreground">
            Created {date.format(item.createdAt)} by {name(item.createdBy) ?? 'a former member'}
            <br />
            Updated {date.format(item.updatedAt)}
          </p>
        </aside>
      </div>
      {editing && <IssueForm issue={item} close={() => setEditing(false)} />}
    </>
  )
}
