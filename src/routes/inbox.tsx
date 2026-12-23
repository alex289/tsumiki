import { useNow } from '../components/use-now'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Bell, Check, Inbox as InboxIcon, Settings2 } from 'lucide-react'
import { useEffect, useEffectEvent, useState } from 'react'
import { shortcutsBlocked } from '../components/item-actions'
import { Avatar, AvatarFallback } from '../components/ui/avatar'
import { UserAvatar } from '../components/user-avatar'
import { Badge } from '../components/ui/badge'
import { Button, buttonVariants } from '../components/ui/button'
import { Segments, Segment } from '../components/ui/segments'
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

// Entries that usually ask for a reaction. Everything else is for information.
const needsYou = new Set<Entry['event']['kind']>([
  'assigned',
  'mention',
  'invitation',
  'reminder',
  'overdue',
])

function Inbox() {
  const { view, account, notify, send } = useProject()
  const { peek, todo } = Route.useSearch()
  const navigate = useNavigate()
  const [tab, setTab] = useState('Unread')
  // An opened entry stays in the unread list until you leave it, so the list does not jump.
  const [kept, setKept] = useState<string[]>([])
  const [error, setError] = useState('')
  const zone = account.timeZone
  const now = useNow()
  const today = local(now, zone).toPlainDate()
  const received = (value: Date) => {
    const time = local(value, zone)
    return time.toPlainDate().equals(today)
      ? time.toPlainTime().toString({ smallestUnit: 'minute' })
      : time.toPlainDate().toLocaleString('en', { month: 'short', day: 'numeric' })
  }
  const groups = new Map<string, Entry[]>()
  for (const entry of view?.entries ?? []) {
    const { event } = entry
    if (tab === 'Unread' && event.readAt && !kept.includes(event.id)) continue
    const personal = needsYou.has(event.kind) || event.included?.includes('mention')
    const label = personal ? 'Needs you' : 'Updates'
    groups.set(label, [...(groups.get(label) ?? []), entry])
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
    setKept((ids) => [...ids, event.id])
    if (event.workspaceId === account.active.id) {
      if (event.docId && projectId)
        await navigate({ to: '/docs', search: { project: projectId, doc: event.docId } })
      else if (event.issueId)
        await navigate({
          to: '.',
          search: projectId ? { peek: event.issueId } : { todo: event.issueId },
          replace: !!(peek ?? todo),
          resetScroll: false,
        })
      if (!event.readAt) await notify({ action: 'read', id: event.id })
      return
    }
    if (!event.readAt) await notify({ action: 'read', id: event.id })
    if (event.kind === 'invitation' || !(event.docId || event.issueId)) return
    const result = await updateAccount({
      data: { action: 'switch', workspaceId: event.workspaceId },
    })
    if (result.error) throw new Error(result.error)
    location.assign(
      event.docId && projectId
        ? '/docs?' + new URLSearchParams({ project: projectId, doc: event.docId })
        : '/inbox?' + new URLSearchParams({ [projectId ? 'peek' : 'todo']: event.issueId! }),
    )
  }
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key.toLowerCase() !== 'e' || event.metaKey || event.ctrlKey || event.altKey) return
    if (shortcutsBlocked(event)) return
    const rows = [...document.querySelectorAll<HTMLElement>('main [data-entry]')]
    const focused = document.activeElement?.closest<HTMLElement>('[data-entry]')
    const row = focused ?? rows.find((r) => r.dataset.item === (peek ?? todo))
    const entry = view?.entries.find((e) => e.event.id === row?.dataset.entry)
    if (!row || !entry) return
    event.preventDefault()
    const index = rows.indexOf(row)
    const next = rows[index + 1] ?? rows[index - 1]
    next?.focus()
    if ((peek || todo) && next && next.dataset.away === undefined) next.click()
    setKept((ids) => ids.filter((id) => id !== entry.event.id))
    if (!entry.event.readAt) void act(() => notify({ action: 'read', id: entry.event.id }))
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event)
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])
  return (
    <Page
      title="Inbox"
      tabs={
        <Segments
          aria-label="Inbox filter"
          value={[tab]}
          onValueChange={(values) => {
            if (values[0]) setTab(values[0])
            setKept([])
          }}
          className="max-sm:order-last sm:ml-4"
        >
          {['Unread', 'All'].map((name) => (
            <Segment key={name} value={name}>
              {name}
              {name === 'Unread' && view?.unread ? ' · ' + view.unread : ''}
            </Segment>
          ))}
        </Segments>
      }
      actions={
        <>
          <Button
            variant="ghost"
            size="sm"
            disabled={!view?.unread}
            onClick={() => {
              setKept([])
              void act(() => notify({ action: 'readAll' }))
            }}
          >
            Mark all as read
          </Button>
          <Link
            to="/settings"
            hash="reminders"
            aria-label="Notification settings"
            title="Notification settings"
            className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
          >
            <Settings2 />
          </Link>
        </>
      }
    >
      <div className="mx-auto max-w-[960px] p-2 md:px-5 md:py-4">
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {!view?.inboxLoaded ? (
          <output className="block p-3 text-subtle">Loading your inbox…</output>
        ) : (
          !groups.size && (
            <EmptyState icon={InboxIcon}>
              {tab === 'All' ? 'Your inbox is empty' : 'You are all caught up'}
            </EmptyState>
          )
        )}
        {['Needs you', 'Updates'].map((label) => {
          const entries = groups.get(label)
          return (
            entries && (
              <section key={label} className="mb-6">
                <h2 className="mb-1 flex gap-2 p-2 text-[13px] font-medium text-secondary-foreground">
                  {label}{' '}
                  <span className="font-normal text-muted-foreground">{entries.length}</span>
                </h2>
                {entries.map((entry) => {
                  const { event, actor, actorImage, title, project, key } = entry
                  const alarm = event.kind === 'reminder' || event.kind === 'overdue'
                  const due = dueLabel(entry, zone, today.toString())
                  const workspace = account.workspaces.find((w) => w.id === event.workspaceId)?.name
                  return (
                    <article key={event.id} className="mb-2">
                      <div
                        className={
                          'flex items-center rounded-xl pr-2 hover:bg-accent ' +
                          (event.issueId && event.issueId === (peek ?? todo)
                            ? 'bg-accent'
                            : !event.readAt
                              ? 'bg-muted'
                              : '')
                        }
                      >
                        <button
                          type="button"
                          data-item={event.issueId ?? event.id}
                          data-entry={event.id}
                          data-away={
                            !event.issueId || event.workspaceId !== account.active.id
                              ? ''
                              : undefined
                          }
                          className="flex w-full min-w-0 items-center gap-3 rounded-xl p-3 text-left"
                          onClick={() => act(() => open(entry))}
                        >
                          <span
                            className={
                              'size-2 shrink-0 rounded-full ' + (event.readAt ? '' : 'bg-brand')
                            }
                          />
                          {alarm ? (
                            <Avatar className="size-7 after:hidden">
                              <AvatarFallback className="bg-amber-500/10 text-xs text-amber-600">
                                <Bell size={14} />
                              </AvatarFallback>
                            </Avatar>
                          ) : (
                            <UserAvatar
                              className="size-7 after:hidden"
                              name={actor ?? ''}
                              image={actorImage}
                              fallbackClassName="bg-brand/10 text-xs text-brand"
                            />
                          )}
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
                            {received(event.createdAt)}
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
            )
          )
        })}
      </div>
    </Page>
  )
}
