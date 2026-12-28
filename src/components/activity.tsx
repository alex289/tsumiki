import { useRouterState } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { local } from '../lib/dates'
import { useNow } from './use-now'
import { useProject } from './projects'
import { MarkdownText } from './markdown'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Label } from './ui/label'
import { MarkdownTextarea } from './image-upload'
import { Avatar } from './issue-badges'
import type { ProjectView } from '../server/domain/projects'
type Entry = NonNullable<ProjectView['detail']>['history'][number]
// Unsent comments by issue. Opening another issue or the full page must not lose them.
// The panel and the full page share them, also while one of them is still sending.
type Draft = { text: string; pending?: boolean }
const drafts = new Map<string, Draft>()
const listeners = new Set<() => void>()
const noDraft: Draft = { text: '' }
function setDraft(issueId: string, draft: Draft) {
  drafts.set(issueId, draft)
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const sources = { mcp: 'MCP', api_key: 'API key', connector: 'Connector' }
export function Activity() {
  const { view, send, account } = useProject()
  const [error, setError] = useState('')
  const now = useNow()
  const hash = useRouterState({ select: (s) => s.location.hash })
  const detailId = view?.detail?.issueId
  const { text, pending } = useSyncExternalStore(
    subscribe,
    useCallback(() => (detailId && drafts.get(detailId)) || noDraft, [detailId]),
    () => noDraft,
  )
  useEffect(() => {
    if (hash.startsWith('comment-'))
      document.getElementById(hash)?.scrollIntoView({ block: 'center' })
  }, [hash, detailId])
  // A controlled field would lose the undo history of the browser with every letter.
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const field = form.current?.querySelector('textarea')
    if (field && field.value !== text) field.value = text
  }, [text, detailId])
  if (!view?.current || !view.detail) return null
  const { issueId, history, comments } = view.detail
  const projectId = view.current.id
  const names = (id: string) =>
    account.members.find((m) => m.userId === id)?.name ?? 'Former member'
  const zone = account.timeZone
  const full = new Intl.DateTimeFormat('en', {
    timeZone: zone,
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  const thisYear = local(now, zone).year
  // The year only matters for older entries. The tooltip always has the full date.
  const date = (at: Date) =>
    local(at, zone).year === thisYear
      ? local(at, zone).toLocaleString('en', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        })
      : full.format(at)
  function describe(entry: Entry) {
    const { action, before, after } = entry
    if (action === 'rename_wikilink')
      return 'updated the link from [[' + before.title + ']] to [[' + after.title + ']]'
    if ('reminders' in after) return 'updated personal reminders'
    if (action === 'todo') return 'created the todo'
    if (action === 'issue') return 'created the issue'
    if (action === 'moveTodo') return 'moved the todo into this project'
    if ('completedAt' in after)
      return after.completedAt ? 'completed the todo' : 'reopened the todo'
    if ('dueDate' in after || 'dueAt' in after) return 'changed the due date'
    if ('snooze' in after) {
      if (!after.snooze) return 'unsnoozed'
      if (after.snooze === 'indefinite') return 'snoozed indefinitely'
      return 'snoozed until ' + date(new Date(String(after.snooze)))
    }
    if (action === 'link' || action === 'unlink')
      return action === 'link' ? 'added a relation' : 'removed a relation'
    const status = (id: unknown) => view?.statuses.find((s) => s.id === id)?.name
    if (after.statusId)
      return 'moved from ' + status(before.statusId) + ' to ' + status(after.statusId)
    if (after.priority) return 'changed priority from ' + before.priority + ' to ' + after.priority
    if ('assigneeId' in after)
      return after.assigneeId
        ? 'assigned to ' + names(String(after.assigneeId))
        : 'removed the assignee'
    if ('effort' in after) return 'changed effort to ' + (after.effort ?? 'none')
    if (after.title) return 'changed the title to “' + after.title + '”'
    if (after.labelIds) return 'changed the labels'
    if ('body' in after) return 'edited the description'
    if ('sourceAssignees' in after) return 'updated source assignees'
    if ('sourceDeadline' in after) return 'updated the source deadline'
    if ('sourceLabels' in after) return 'updated source labels'
    if ('sourceState' in after) return 'updated the source state'
    return 'reordered the issue'
  }
  return (
    <section>
      <h2 className="mb-3 text-[13px] font-medium text-subtle">Activity</h2>
      {/* The newest entry comes first, so the answer belongs above it. */}
      <form
        ref={form}
        className="grid gap-2 rounded-xl border bg-card p-3 shadow-xs"
        onSubmit={async (e) => {
          e.preventDefault()
          const body = text.trim()
          if (!body || pending) return
          setDraft(issueId, { text, pending: true })
          setError('')
          try {
            await send({ action: 'comment', issueId, projectId, body })
            setDraft(issueId, noDraft)
          } catch {
            setDraft(issueId, { text })
            setError('Could not post your comment. Please try again.')
          }
        }}
      >
        <Label htmlFor="comment" className="text-xs">
          Comment
        </Label>
        <MarkdownTextarea
          id="comment"
          name="body"
          placeholder="Write a comment in Markdown…"
          rows={2}
          onChange={(e) => setDraft(issueId, { text: e.target.value, pending })}
          className="resize-y"
          required
          disabled={pending}
          actions={
            <Button type="submit" size="sm" disabled={pending}>
              Post comment
            </Button>
          }
        />
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </form>
      <div className="mt-4 grid gap-3 empty:hidden">
        {history
          .slice()
          .reverse()
          .map((entry) => {
            const comment =
              entry.action === 'comment' ? comments.find((c) => c.id === entry.entityId) : undefined
            const anchor = comment ? 'comment-' + comment.id : undefined
            return (
              <div
                id={anchor}
                aria-current={anchor === hash ? 'location' : undefined}
                key={entry.id}
                className="flex items-start gap-2 text-[13px] aria-[current=location]:rounded-lg aria-[current=location]:ring-2 aria-[current=location]:ring-brand/50"
              >
                <Avatar id={entry.actorId} />
                <div
                  className={
                    'min-w-0 flex-1 ' +
                    (comment ? 'rounded-xl border bg-card p-3 shadow-xs' : 'pt-px')
                  }
                >
                  <div className="flex flex-wrap items-baseline gap-1 text-subtle wrap-anywhere">
                    <strong className="font-medium text-foreground">
                      {names(entry.actorId)}
                      {entry.source !== 'ui' && entry.clientName && ' via ' + entry.clientName}
                    </strong>
                    {entry.source !== 'ui' && (
                      <Badge variant="secondary" className="bg-brand/10 px-1.5 text-agent">
                        {sources[entry.source]}
                      </Badge>
                    )}
                    {!comment && <span>{describe(entry)}</span>}
                    <time
                      dateTime={entry.createdAt.toISOString()}
                      title={full.format(entry.createdAt)}
                      className="ml-auto text-xs text-muted-foreground"
                    >
                      {date(entry.createdAt)}
                    </time>
                  </div>
                  {comment && (
                    <div className="mt-2 text-sm">
                      <MarkdownText targets={view?.targets}>{comment.body}</MarkdownText>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
      </div>
    </section>
  )
}
