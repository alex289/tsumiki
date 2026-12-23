import { useNavigate } from '@tanstack/react-router'
import { CalendarDays, SquareCheck, X } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { dueLabel } from '../lib/dates'
import { todoFields } from '../lib/project'
import { completeToken, parseEntry, suggestTokens } from '../lib/quick-entry'
import { Avatar, Priority } from './issue-badges'
import { IssueForm, type IssueDraft } from './issue-form'
import { ProjectScope, ProjectTile, useProject } from './projects'
import { RepeatSelect } from './schedule'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog'
import { Kbd } from './ui/kbd'
import { toasts } from './ui/toast'

function Chip({
  icon,
  children,
  remove,
  label,
}: {
  icon: ReactNode
  children: ReactNode
  remove?: () => void
  label?: string
}) {
  return (
    <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-md bg-brand/10 px-2 text-[13px] text-agent">
      {icon}
      <span className="truncate">{children}</span>
      {remove && (
        <button type="button" aria-label={label} onClick={remove} className="-mr-0.5 rounded-sm">
          <X size={14} />
        </button>
      )}
    </span>
  )
}

// One line for issues and todos. Without a project the entry becomes a todo.
export function QuickEntry({
  projectId: initialProject,
  text = '',
  close,
}: {
  projectId?: string
  text?: string
  close: () => void
}) {
  const { account, shell, send } = useProject()
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [value, setValue] = useState(text)
  const [context, setContext] = useState(initialProject)
  const [keepDate, setKeepDate] = useState(false)
  const [assign, setAssign] = useState(!account.active.personalOwnerId)
  const [draft, setDraft] = useState<IssueDraft>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const projects = shell?.projects ?? []
  const entries = { projects, members: account.members, userId: account.id, zone: account.timeZone }
  const entry = parseEntry(value, entries, keepDate)
  const suggestions = suggestTokens(value, entries)
  const projectId = entry.projectId ?? context
  const project = projects.find((p) => p.id === projectId)
  // A shared todo belongs to its author unless they hand it to someone or leave it open.
  const assigneeId = entry.assigneeId ?? (!project && assign ? account.id : null)
  const assignee = account.members.find((m) => m.userId === assigneeId)
  const { title, dueAt, dueDate } = entry
  const due = dueLabel(entry, account.timeZone)
  const priority = entry.priority ?? 'None'

  function pick(token: string) {
    setValue(completeToken(value, token))
    input.current?.focus()
  }
  async function submit(another: boolean) {
    // Without the projects, an issue would silently become a todo.
    if (!title || pending || !shell) return
    setPending(true)
    setError('')
    try {
      const shared = { title, priority, assigneeId, dueAt, dueDate }
      let id: string
      if (project)
        id = await send({
          action: 'issue',
          projectId: project.id,
          fields: { ...shared, body: '', effort: null, labelIds: [] },
        })
      else {
        const repeat = new FormData(form.current!).get('repeat')
        id = await send({
          action: 'todo',
          fields: {
            ...shared,
            recurrence: due ? todoFields.shape.recurrence.parse(repeat || null) : null,
          },
        })
      }
      const toast = toasts.add({
        title: (project ? 'Issue in ' + project.name : 'Todo') + ' created',
        actionProps: {
          children: 'Open',
          onClick() {
            toasts.close(toast)
            void navigate({
              to: '.',
              search: (old) => ({
                ...old,
                issue: undefined,
                peek: project ? id : undefined,
                todo: project ? undefined : id,
              }),
            })
          },
        },
      })
      if (!another) return close()
      setValue('')
      setKeepDate(false)
      input.current?.focus()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create this. Try again.')
    } finally {
      setPending(false)
    }
  }
  if (draft && project)
    return (
      <ProjectScope projectId={project.id}>
        <IssueForm draft={draft} close={close} />
      </ProjectScope>
    )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={input}
        className="top-[12dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[36rem]"
      >
        <DialogTitle className="sr-only">New issue or todo</DialogTitle>
        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault()
            void submit(false)
          }}
        >
          <input
            ref={input}
            aria-label="New issue or todo"
            aria-describedby="entry-help"
            autoComplete="off"
            className="h-14 w-full bg-transparent px-4 text-base outline-none"
            placeholder={
              projects.length
                ? 'Fix login #' + projects[0].key.toLowerCase() + ' tomorrow at 9am !high'
                : 'Review release notes tomorrow at 9am'
            }
            value={value}
            readOnly={pending}
            onChange={(e) => {
              setValue(e.target.value)
              setKeepDate(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Tab' && !e.shiftKey && suggestions.length) {
                e.preventDefault()
                pick(suggestions[0])
              }
              if (e.key === 'Enter' && e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void submit(true)
              }
            }}
          />
          <div className="flex min-h-11 flex-wrap items-center gap-1.5 px-4 pb-3.5">
            {suggestions.length ? (
              <>
                {suggestions.map((token) => (
                  <Button
                    key={token}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => pick(token)}
                  >
                    {token}
                  </Button>
                ))}
                <span className="text-xs text-subtle max-sm:hidden">
                  <Kbd>Tab</Kbd> uses the first
                </span>
              </>
            ) : (
              <>
                {project ? (
                  <Chip
                    icon={<ProjectTile id={project.id} />}
                    label="Create a todo instead"
                    remove={entry.projectId ? undefined : () => setContext(undefined)}
                  >
                    Issue in {project.name}
                  </Chip>
                ) : (
                  <Chip icon={<SquareCheck size={14} />}>Todo</Chip>
                )}
                {due && (
                  <Chip
                    icon={<CalendarDays size={14} />}
                    label="Keep date in title"
                    remove={() => setKeepDate(true)}
                  >
                    {due}
                  </Chip>
                )}
                {entry.priority && (
                  <Chip icon={<Priority value={entry.priority} />}>{entry.priority}</Chip>
                )}
                {assignee && (
                  <Chip
                    icon={<Avatar id={assignee.userId} />}
                    label="Leave unassigned"
                    remove={entry.assigneeId ? undefined : () => setAssign(false)}
                  >
                    {assignee.userId === account.id ? 'You' : assignee.name}
                  </Chip>
                )}
                {due && !project && <RepeatSelect compact />}
              </>
            )}
          </div>
          {error && (
            <p role="alert" className="px-4 pb-3 text-destructive">
              {error}
            </p>
          )}
          <footer className="flex items-center gap-3 border-t bg-muted px-4 py-2.5 text-xs text-subtle">
            <p id="entry-help" className="mr-auto flex flex-wrap gap-x-3 gap-y-1">
              <span>
                <Kbd>#</Kbd> Project
              </span>
              <span>
                <Kbd>@</Kbd> Person
              </span>
              <span>
                <Kbd>!</Kbd> Priority
              </span>
              <span className="max-sm:hidden">
                <Kbd>Shift Enter</Kbd> Add another
              </span>
            </p>
            {project && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setDraft({ title, priority, assigneeId, dueAt, dueDate })}
              >
                More fields
              </Button>
            )}
            <Button type="submit" size="sm" disabled={!title || pending || !shell}>
              Create
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  )
}
