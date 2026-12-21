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
        <ul className="max-w-5xl px-4 py-3 md:px-6 divide-y">
          {view.assigned.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                className="flex items-center flex-wrap gap-3 hover:bg-muted w-full py-3 text-left"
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
                <span className="font-mono text-xs text-subtle">{i.key}</span>
                <span className="flex-1 min-w-32 font-medium wrap-anywhere">
                  {i.title}
                  <span className="block text-xs font-normal text-subtle">
                    {account.workspaces.find((w) => w.id === i.workspaceId)?.name} / {i.project}
                  </span>
                </span>
                <span className="flex gap-2 items-center text-[13px] text-subtle">
                  <span className="size-2 rounded-full" style={{ background: i.color }} />
                  {i.status}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Page>
  )
}
