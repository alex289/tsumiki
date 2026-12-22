import { useNow } from '../components/use-now'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Bell, Check, Inbox as InboxIcon } from 'lucide-react'
import { useState } from 'react'
import { Avatar, AvatarFallback } from '../components/ui/avatar'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '../components/ui/toggle-group'
import { EmptyState, Page } from '../components/page'
import { useProject } from '../components/projects'
import { dueLabel, local, snoozeTime } from '../lib/dates'
import { updateAccount } from '../lib/account'
import type { ProjectView } from '../server/domain/projects'

export const Route = createFileRoute('/inbox')({ component: Inbox })
type Entry = ProjectView['entries'][number]
const verbs = {
  agent: 'updated',
  invitation: 'invited you to',
  assigned: 'assigned you',
  comment: 'commented on',
  mention: 'mentioned you in',
  status: 'updated',
  reminder: 'Reminder',
  overdue: 'Overdue',
}

function Inbox() {
  const { view, account, notify, send } = useProject()
  const [tab, setTab] = useState('All')
  const [error, setError] = useState('')
  const zone = account.timeZone
  const now = useNow()
  const today = local(now, zone).toPlainDate()
  const yesterday = today.subtract({ days: 1 }).toString()
  const groups = new Map<string, Entry[]>()
  for (const entry of view?.entries ?? []) {
    const event = entry.event
    if (
      (tab === 'Unread' && event.readAt) ||
      (tab === 'Mentions' && event.kind !== 'mention' && !event.included?.includes('mention'))
    )
      continue
    const date = local(event.createdAt, zone).toPlainDate()
    const label = date.equals(today)
      ? 'Today'
      : date.toString() === yesterday
        ? 'Yesterday'
        : date.toLocaleString('en', { dateStyle: 'medium' })
    const group = groups.get(label) ?? []
    group.push(entry)
    groups.set(label, group)
  }
  async function act(callback: () => Promise<unknown>) {
    setError('')
    try {
      await callback()
    } catch {
      setError('Could not update your inbox. Please try again.')
    }
  }
  async function open({ event, projectId }: Entry) {
    if (!event.readAt) await notify({ action: 'read', id: event.id })
    if (event.kind === 'invitation') return
    if (event.workspaceId !== account.active.id) {
      const result = await updateAccount({
        data: { action: 'switch', workspaceId: event.workspaceId },
      })
      if (result.error) throw new Error(result.error)
    }
    if (event.docId && projectId)
      return location.assign(
        '/docs?' + new URLSearchParams({ project: projectId, doc: event.docId }),
      )
    if (!event.issueId) return
    location.assign(
      projectId
        ? '/issues?' + new URLSearchParams({ project: projectId, issue: event.issueId })
        : '/todos?' + new URLSearchParams({ todo: event.issueId }),
    )
  }
  return (
    <Page
      title="Inbox"
      tabs={
        <ToggleGroup
          aria-label="Inbox filter"
          spacing={0}
          value={[tab]}
          onValueChange={(values) => {
            if (values[0]) setTab(values[0])
          }}
          className="rounded-lg bg-accent p-0.5 max-sm:order-last sm:ml-4"
        >
          {['All', 'Unread', 'Mentions'].map((name) => (
            <ToggleGroupItem
              key={name}
              value={name}
              size="sm"
              className="h-7 rounded-md px-3 text-[13px] text-subtle aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
            >
              {name}
              {name === 'Unread' && view?.unread ? ' · ' + view.unread : ''}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
      actions={
        <Button
          variant="outline"
          size="sm"
          disabled={!view?.unread}
          onClick={() => act(() => notify({ action: 'readAll' }))}
        >
          Mark all as read
        </Button>
      }
    >
      <div className="flex flex-col lg:flex-row">
        <div className="min-w-0 flex-1 p-4 md:p-6">
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {view && !groups.size && (
            <EmptyState icon={InboxIcon}>
              {tab === 'All'
                ? 'Your inbox is empty'
                : tab === 'Unread'
                  ? 'No unread notifications'
                  : 'No mentions'}
            </EmptyState>
          )}
          {[...groups].map(([label, entries]) => (
            <section key={label} className="mb-6">
              <h2 className="mb-2 px-2 text-[13px] font-medium text-subtle">{label}</h2>
              {entries.map((entry) => {
                const { event, actor, title, project, key } = entry
                const alarm = event.kind === 'reminder' || event.kind === 'overdue'
                const due = dueLabel(entry, zone, today.toString())
                const workspace = account.workspaces.find((w) => w.id === event.workspaceId)?.name
                return (
                  <article key={event.id} className="mb-2">
                    <div
                      className={
                        'flex items-center rounded-xl pr-2 hover:bg-accent ' +
                        (!event.readAt ? 'bg-muted' : '')
                      }
                    >
                      <button
                        className="flex w-full min-w-0 items-center gap-3 p-3 text-left"
                        onClick={() => act(() => open(entry))}
                      >
                        <span
                          className={
                            'size-2 shrink-0 rounded-full ' + (event.readAt ? '' : 'bg-brand')
                          }
                        />
                        <Avatar className="size-7 after:hidden">
                          <AvatarFallback
                            className={
                              'text-xs ' +
                              (alarm ? 'bg-amber-500/10 text-amber-600' : 'bg-brand/10 text-brand')
                            }
                          >
                            {alarm ? <Bell size={14} /> : actor?.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <span className="grid min-w-0 flex-1 gap-1">
                          <span className="wrap-anywhere">
                            {!alarm && (
                              <strong>
                                {actor ?? 'Former member'}
                                {event.clientName && ' via ' + event.clientName}{' '}
                              </strong>
                            )}
                            {verbs[event.kind]}
                            {alarm ? ' · ' : ' '}
                            <span className="font-medium">{key ?? title}</span>
                            {event.kind === 'invitation'
                              ? ' · Open the invitation link to join.'
                              : event.description && ' · ' + event.description}
                            {event.count > 1 && (
                              <Badge
                                variant="secondary"
                                className="ml-2 rounded px-1.5 font-normal"
                              >
                                {event.count} updates
                                {event.kind !== 'mention' && event.included?.includes('mention')
                                  ? ' · Mentioned you'
                                  : ''}
                              </Badge>
                            )}
                            {alarm && due && ' · Due ' + due}
                          </span>
                          <span className="truncate text-xs text-subtle">
                            {workspace} ·{' '}
                            {project ?? (event.kind === 'invitation' ? 'Invitation' : 'Todo')}
                            {key && ' · ' + title}
                          </span>
                        </span>
                        <time
                          dateTime={event.createdAt.toISOString()}
                          className="text-xs text-subtle"
                        >
                          {local(event.createdAt, zone)
                            .toPlainTime()
                            .toString({ smallestUnit: 'minute' })}
                        </time>
                      </button>
                      {!event.readAt && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label="Mark as read"
                          onClick={() => act(() => notify({ action: 'read', id: event.id }))}
                        >
                          <Check />
                        </Button>
                      )}
                    </div>
                    {alarm &&
                      !entry.completedAt &&
                      entry.category !== 'Done' &&
                      entry.category !== 'Cancelled' && (
                        <div className="mt-1 flex flex-wrap items-center gap-1 pl-3 sm:pl-14">
                          {entry.snoozedUntil ? (
                            <span className="text-xs text-subtle">
                              {entry.snoozedUntil > now
                                ? 'Snoozed until ' +
                                  dueLabel(
                                    { dueDate: null, dueAt: entry.snoozedUntil },
                                    zone,
                                    today.toString(),
                                  )
                                : 'Snoozed'}
                            </span>
                          ) : (
                            <>
                              <span className="mr-1 text-xs text-subtle">Remind me</span>
                              {(
                                [
                                  ['hour', 'In 1 hour'],
                                  ['evening', 'This evening'],
                                  ['morning', 'Tomorrow morning'],
                                ] as const
                              ).map(
                                ([choice, label]) =>
                                  snoozeTime(choice, now, zone) && (
                                    <Button
                                      key={choice}
                                      size="xs"
                                      variant="outline"
                                      onClick={() =>
                                        act(() =>
                                          notify({ action: 'snooze', id: event.id, choice }),
                                        )
                                      }
                                    >
                                      {label}
                                    </Button>
                                  ),
                              )}
                            </>
                          )}
                          {!entry.projectId && event.workspaceId === account.active.id && (
                            <Button
                              variant="outline"
                              size="xs"
                              className="ml-1"
                              onClick={() =>
                                act(async () => {
                                  await send({
                                    action: 'editTodo',
                                    issueId: event.issueId!,
                                    fields: { done: true },
                                  })
                                  await notify({ action: 'read', id: event.id })
                                })
                              }
                            >
                              Mark complete
                            </Button>
                          )}
                        </div>
                      )}
                  </article>
                )
              })}
            </section>
          ))}
        </div>
        <aside className="border-t p-6 text-[13px] lg:min-h-[calc(100dvh-64px)] lg:w-64 lg:border-t-0 lg:border-l">
          <h2 className="mb-4 text-subtle">Notifications</h2>
          <div className="flex items-center gap-2">
            <InboxIcon size={16} /> In-app <span className="ml-auto text-emerald-600">On</span>
          </div>
          <Link
            to="/settings"
            hash="reminders"
            className="mt-5 block text-subtle underline underline-offset-2"
          >
            Default reminders
          </Link>
        </aside>
      </div>
    </Page>
  )
}
