import { useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { manageCalendar } from '../lib/notification-api'
import { Button } from './ui/button'
import { Input } from './ui/input'

export function Calendar({ workspaceId, enabled }: { workspaceId: string; enabled: boolean }) {
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const router = useRouter()
  async function change(action: 'create' | 'revoke') {
    if (enabled && !window.confirm('The current calendar link will stop working. Continue?')) return
    setBusy(true)
    setError(false)
    try {
      setUrl(await manageCalendar({ data: { workspaceId, action } }))
      await router.invalidate()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <p className="text-sm text-subtle">
        Subscribe to open issues and todos with due dates across all your workspaces. Anyone with
        the link can see their titles and deadlines.
      </p>
      {url && (
        <>
          <Input
            aria-label="Private calendar URL"
            readOnly
            value={url}
            onFocus={(e) => e.target.select()}
          />
          <p className="text-xs text-subtle">Copy this link now. It is shown only once.</p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => change('create')}>
          {enabled ? 'Replace calendar link' : 'Create calendar link'}
        </Button>
        {enabled && (
          <Button variant="outline" disabled={busy} onClick={() => change('revoke')}>
            Revoke calendar link
          </Button>
        )}
      </div>
      {error && <p role="alert">Could not update your calendar link.</p>}
    </>
  )
}
