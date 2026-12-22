import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useProject } from '../components/projects'
import { Button } from '../components/ui/button'
import { Label } from '../components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select'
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
  const projectItems = [
    { value: '', label: 'Entire workspace' },
    ...(view?.projects.map((p) => ({ value: p.id, label: p.name })) ?? []),
  ]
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
          <div className="space-y-2 rounded-lg bg-muted p-4">
            <p className="break-all">Client ID · {client.clientId}</p>
            <p className="break-all">Return to · {client.redirect}</p>
          </div>
          <ul className="list-disc space-y-1 pl-5">
            {client.scopes.includes('read') && <li>Read and search issues and docs</li>}
            {client.scopes.includes('write') && <li>Create and edit issues, comments and docs</li>}
            {client.scopes.includes('offline_access') && <li>Renew access while you’re away</li>}
          </ul>
          <div className="grid gap-1.5">
            <Label htmlFor="authorize-project">Project access</Label>
            <Select
              value={projectId}
              items={projectItems}
              onValueChange={(value) => setProject(value ?? '')}
            >
              <SelectTrigger id="authorize-project" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {projectItems.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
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
