import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { CircleDot } from 'lucide-react'
import { EmptyState, Page } from '../components/page'
import { useProject } from '../components/projects'
import { updateAccount } from '../lib/account'

export const Route = createFileRoute('/my-issues')({ component: MyIssues })

function MyIssues() {
  const { account, view } = useProject()
  const navigate = useNavigate()
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(false)
  return (
    <Page title="My issues">
      {failed && (
        <p role="alert" className="p-4 text-destructive">
          Could not open this issue. Check your workspace access and try again.
        </p>
      )}
      {!view?.assigned ? (
        <output className="block p-5 text-subtle">Loading assignments…</output>
      ) : !view.assigned.length ? (
        <EmptyState icon={CircleDot}>No issues assigned to you</EmptyState>
      ) : (
        <section className="max-w-5xl p-4 md:p-6">
          <h2 className="mb-3 flex items-center gap-2 text-[13px] font-medium text-subtle">
            Assigned to me{' '}
            <span className="rounded-sm bg-accent px-1.5 text-xs tabular-nums">
              {view.assigned.length}
            </span>
          </h2>
          <ul className="divide-y overflow-hidden rounded-lg border">
            {view.assigned.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted focus-visible:-outline-offset-2 sm:gap-5 sm:px-4"
                  disabled={pending}
                  onClick={async () => {
                    const search = { project: i.projectId, issue: i.id }
                    setFailed(false)
                    if (i.workspaceId === account.active.id)
                      return navigate({ to: '/issues', search })
                    setPending(true)
                    try {
                      const result = await updateAccount({
                        data: { action: 'switch', workspaceId: i.workspaceId },
                      })
                      if (result.error) throw new Error(result.error)
                      location.assign('/issues?' + new URLSearchParams(search))
                    } catch {
                      setFailed(true)
                      setPending(false)
                    }
                  }}
                >
                  <span className="max-w-24 truncate font-mono text-xs text-muted-foreground sm:w-20">
                    {i.key}
                  </span>
                  <span className="font-medium wrap-anywhere">
                    {i.title}
                    <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                      {account.workspaces.find((w) => w.id === i.workspaceId)?.name} / {i.project}
                    </span>
                  </span>
                  <span className="flex max-w-24 items-center gap-1.5 rounded-md bg-accent px-2 py-1 text-xs text-subtle sm:max-w-48">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: i.color }}
                    />
                    <span className="truncate">{i.status}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  )
}
