import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { MarkdownTextarea } from './image-upload'
import type { Issue } from './issue-form'
import { MarkdownText } from './markdown'
import { useProject } from './projects'
import { Button } from './ui/button'

// Unsaved texts by issue. Opening another issue in between must not lose them.
const drafts = new Map<string, string>()

// The description of an issue, edited where it is read.
export function Description({ issue }: { issue: Issue }) {
  const { view, send } = useProject()
  // The text from when editing began. Null while reading.
  const [initial, setInitial] = useState(drafts.has(issue.id) ? issue.body : null)
  const [restored, setRestored] = useState(initial !== null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (issue.external && !issue.body) return null
  function stop() {
    drafts.delete(issue.id)
    setInitial(null)
    setRestored(false)
    setError('')
  }
  const edit = () => setInitial(issue.body)
  if (initial === null)
    return (
      <section>
        {issue.body ? (
          <>
            <div className="mb-1.5 flex h-7 items-center justify-between">
              <h2 className="text-[13px] font-medium text-subtle">Description</h2>
              {!issue.external && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="-mr-2.5 text-subtle"
                  aria-label="Edit description"
                  onClick={edit}
                >
                  <Pencil />
                  Edit
                </Button>
              )}
            </div>
            <MarkdownText targets={view?.targets}>{issue.body}</MarkdownText>
          </>
        ) : (
          <button
            type="button"
            className="w-full rounded-md border border-dashed border-divider px-3 py-2.5 text-left text-sm text-subtle transition-colors hover:border-muted-foreground hover:text-foreground"
            onClick={edit}
          >
            Add a description…
          </button>
        )}
      </section>
    )
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const body = String(new FormData(e.currentTarget).get('body'))
        setPending(true)
        setError('')
        try {
          if (body !== initial)
            await send({
              action: 'update',
              projectId: issue.projectId!,
              issueId: issue.id,
              fields: { body },
            })
          stop()
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not save the description.')
        } finally {
          setPending(false)
        }
      }}
    >
      <MarkdownTextarea
        name="body"
        aria-label="Description"
        placeholder="Description in Markdown…"
        rows={6}
        className="max-h-[60dvh] min-h-36 resize-y p-3 font-mono text-[13px] leading-relaxed md:text-[13px]"
        defaultValue={drafts.get(issue.id) ?? initial}
        disabled={pending}
        // The user asked to edit. A restored draft must not take the focus.
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        autoFocus={!restored}
        onChange={(e) => drafts.set(issue.id, e.target.value)}
        onKeyDown={(e) => {
          // Escape only leaves when there is nothing to lose.
          if (e.key === 'Escape' && e.currentTarget.value === initial) stop()
        }}
        actions={
          <>
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={stop}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              Save
            </Button>
          </>
        }
      />
      {error && (
        <p role="alert" className="mt-2 text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}
