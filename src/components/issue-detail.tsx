import { providerNames } from '../lib/connectors'
import { Backlinks } from './backlinks'
import { dueLabel, local } from '../lib/dates'
import { useNow } from './use-now'
import { Link } from '@tanstack/react-router'
import { useMemo, useState, type ReactNode } from 'react'
import { Bell, CalendarDays, CircleUserRound, Link2, Pencil, Tag } from 'lucide-react'
import { Button } from './ui/button'
import { useProject } from './projects'
import { MarkdownText } from './markdown'
import { IssueForm, type Issue } from './issue-form'
import { useItemActions, useItems } from './item-actions'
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
  edit?: (anchor: Element) => void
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
            onClick={(e) => edit(e.currentTarget)}
          >
            {children}
          </Button>
        )}
      </dd>
    </div>
  )
}

function effortLabel(effort: string | null, mode: string) {
  if (!effort || mode === 'sizes') return effort
  return effort + (effort === '1' ? ' point' : ' points')
}
function Source({ issue: { external } }: { issue: Issue }) {
  const { account } = useProject()
  if (!external) return null
  return (
    <section aria-label="Source" className="mb-4 rounded-lg border p-3 space-y-1">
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
    </section>
  )
}

export function IssueDetail({ issueId }: { issueId: string }) {
  const { view, account } = useProject()
  const [editing, setEditing] = useState(false)
  const [copy, setCopy] = useState('Copy link')
  const { openMenu } = useItemActions()
  const item = view?.issues.find((i) => i.id === issueId)
  useItems(view?.issues, view?.statuses)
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
          to="/board"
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
          <Source issue={item} />
          <dl>
            <Property
              name="Status"
              edit={item.external ? undefined : (anchor) => openMenu('status', item, anchor)}
            >
              <StatusIcon status={status} />
              {status.name}
            </Property>
            <Property name="Priority" edit={(anchor) => openMenu('priority', item, anchor)}>
              <Priority value={item.priority} />
              {item.priority}
            </Property>
            <Property name="Effort" edit={edit}>
              {effortLabel(item.effort, project.effortMode) || 'None'}
            </Property>
            <Property
              name="Due date"
              edit={
                item.external?.sourceDueAt ? undefined : (anchor) => openMenu('due', item, anchor)
              }
            >
              {dueLabel(item, account.timeZone) || 'None'}
            </Property>
            <Property name="Reminders" edit={edit}>
              {item.reminders.length ? item.reminders.length + ' · Only you' : 'None'}
            </Property>
            <Property
              name="Assignee"
              edit={
                item.external?.assignees.length
                  ? undefined
                  : (anchor) => openMenu('assignee', item, anchor)
              }
            >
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
                <Link className="hover:underline" to="/board" search={{ project: project.id }}>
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

const chip =
  'inline-flex h-8 max-w-full items-center gap-2 rounded-md border px-2.5 text-[13px] hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent'

// The compact version of an issue for the side panel.
export function IssueSummary({ issueId }: { issueId: string }) {
  const { view, account, send } = useProject()
  const { edit, locked, openMenu } = useItemActions()
  const [error, setError] = useState('')
  const now = useNow()
  const item = view?.issues.find((i) => i.id === issueId)
  const own = useMemo(() => (item ? [item] : []), [item])
  useItems(own, view?.statuses)
  const project = view?.current
  if (!item || !project || !view)
    return <p className="p-5 text-subtle">This issue is no longer available.</p>
  const status = view.statuses.find((s) => s.id === item.statusId)!
  const assignee =
    account.members.find((m) => m.userId === item.assigneeId)?.name ??
    (item.assigneeId ? 'Former member' : item.external?.assignees.join(', '))
  const today = local(now, account.timeZone).toPlainDate().toString()
  const due = dueLabel(item, account.timeZone, today)
  return (
    <div className="p-5">
      <PanelTitle
        key={item.title}
        title={item.title}
        readOnly={!!item.external}
        save={async (title) => {
          setError('')
          try {
            await send({
              action: 'update',
              projectId: project.id,
              issueId: item.id,
              fields: { title },
            })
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
      <div className="mt-3 mb-5 flex flex-wrap gap-1.5">
        <button
          type="button"
          className={chip}
          aria-label={'Status: ' + status.name}
          title={locked(item, 'status')}
          disabled={!!locked(item, 'status')}
          onClick={(e) => openMenu('status', item, e.currentTarget)}
        >
          <StatusIcon status={status} />
          {status.name}
        </button>
        <button
          type="button"
          className={chip}
          aria-label={'Priority: ' + item.priority}
          onClick={(e) => openMenu('priority', item, e.currentTarget)}
        >
          <Priority value={item.priority} />
          {item.priority === 'None' ? 'Priority' : item.priority}
        </button>
        <button
          type="button"
          className={chip}
          aria-label={'Assignee: ' + (assignee || 'Unassigned')}
          title={locked(item, 'assignee')}
          disabled={!!locked(item, 'assignee')}
          onClick={(e) => openMenu('assignee', item, e.currentTarget)}
        >
          {item.assigneeId ? <Avatar id={item.assigneeId} /> : <CircleUserRound size={15} />}
          <span className="truncate">{assignee || 'Assign'}</span>
        </button>
        <button
          type="button"
          className={chip}
          aria-label={'Due date: ' + (due || 'None')}
          title={locked(item, 'due')}
          disabled={!!locked(item, 'due')}
          onClick={(e) => openMenu('due', item, e.currentTarget)}
        >
          <CalendarDays size={15} />
          {due || 'Due date'}
        </button>
        {item.effort && (
          <button
            type="button"
            className={chip}
            aria-label={'Effort: ' + effortLabel(item.effort, project.effortMode)}
            onClick={() => edit(item)}
          >
            {effortLabel(item.effort, project.effortMode)}
          </button>
        )}
        {!!item.reminders.length && (
          <button
            type="button"
            className={chip}
            aria-label={'Reminders: ' + item.reminders.length}
            onClick={() => edit(item)}
          >
            <Bell size={15} />
            {item.reminders.length} · Only you
          </button>
        )}
        <button
          type="button"
          className={chip + ' min-h-8 h-auto flex-wrap py-1'}
          aria-label="Edit labels"
          onClick={() => edit(item)}
        >
          {item.labelIds.length || item.external?.labels.length ? (
            <Labels issue={item} />
          ) : (
            <>
              <Tag size={15} /> Labels
            </>
          )}
        </button>
      </div>
      <Source issue={item} />
      {item.body ? (
        <MarkdownText targets={view.targets}>{item.body}</MarkdownText>
      ) : (
        !item.external && (
          <Button variant="ghost" className="-ml-2.5 text-subtle" onClick={() => edit(item)}>
            Add a description…
          </Button>
        )
      )}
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
  save,
}: {
  title: string
  readOnly?: boolean
  save: (title: string) => Promise<void>
}) {
  const style = 'text-xl leading-snug font-semibold tracking-[-0.02em] wrap-anywhere'
  if (readOnly) return <h2 className={style}>{title}</h2>
  return (
    <textarea
      aria-label="Title"
      rows={1}
      defaultValue={title}
      className={
        style +
        ' -mx-2 block field-sizing-content w-[calc(100%+1rem)] resize-none rounded-md bg-transparent px-2 py-1 hover:bg-muted'
      }
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.value = title
        if ((e.key === 'Enter' && !e.nativeEvent.isComposing) || e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          e.currentTarget.blur()
        }
      }}
      onBlur={(e) => {
        const next = e.target.value.trim()
        if (!next) e.target.value = title
        else if (next !== title) void save(next)
      }}
    />
  )
}
export const panelChip = chip
