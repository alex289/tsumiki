import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useProject } from '../components/projects'
import { Button } from '../components/ui/button'
import { fieldClass } from '../components/ui/modal'
import { authorizeClient } from '../lib/grants'
export const Route = createFileRoute('/authorize')({ component: Authorize })
function Authorize() {
  const { account, view } = useProject()
  const workspaceId = account.active.id
  const [client, setClient] = useState<Awaited<ReturnType<typeof authorizeClient>>>()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [projectId, setProject] = useState('')
  useEffect(() => {
    authorizeClient({ data: { workspaceId, query: location.search.slice(1) } }).then(
      setClient,
      () => setFailed(true),
    )
  }, [workspaceId])
  async function choose(accept: boolean) {
    setBusy(true)
    try {
      const result = await authorizeClient({
        data: {
          workspaceId,
          query: location.search.slice(1),
          accept,
          projectId: projectId || undefined,
        },
      })
      if (!result.url) throw new Error()
      location.assign(result.url)
    } catch {
      setFailed(true)
    }
  }
  return (
    <section className="mx-auto max-w-lg space-y-5 p-8 text-sm">
      <h1 className="text-xl font-semibold">Authorize MCP access</h1>
      {failed ? (
        <p role="alert">This request is invalid or expired. Reconnect from your MCP client.</p>
      ) : !client?.name ? (
        <p>Checking request…</p>
      ) : (
        <>
          <p className="break-all">
            <strong>{client.name}</strong> wants to act as {account.email} in{' '}
            <strong>{account.active.name}</strong>. Only approve clients you trust.
          </p>
          <div className="bg-muted space-y-2 rounded-lg p-4">
            <p className="break-all">Client ID · {client.clientId}</p>
            <p className="break-all">Return to · {client.redirect}</p>
          </div>
          <ul className="list-disc space-y-1 pl-5">
            {client.scopes.includes('read') && <li>Read and search issues and docs</li>}
            {client.scopes.includes('write') && <li>Create and edit issues, comments and docs</li>}
            {client.scopes.includes('offline_access') && <li>Renew access while you’re away</li>}
          </ul>
          <label className="block">
            Project access
            <select
              className={fieldClass}
              value={projectId}
              onChange={(e) => setProject(e.target.value)}
            >
              <option value="">Entire workspace</option>
              {view?.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2">
            <Button disabled={busy} variant="outline" onClick={() => choose(false)}>
              Deny
            </Button>
            <Button disabled={busy || !view} onClick={() => choose(true)}>
              Allow access
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
