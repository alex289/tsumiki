import { Pin, PinOff } from 'lucide-react'
import { useState } from 'react'
import { savePin } from '../lib/project-api'
import type { PinCommand } from '../lib/project'
import { useProject } from './projects'
import { Button } from './ui/button'
import { toasts } from './ui/toast'

export function PinButton({ kind, targetId }: Pick<PinCommand, 'kind' | 'targetId'>) {
  const { account, shell, reload } = useProject()
  const [busy, setBusy] = useState(false)
  const pinned = !!shell?.pins.some((p) => p.targetId === targetId)
  const label = pinned ? 'Unpin from sidebar' : 'Pin to sidebar'
  const Icon = pinned ? PinOff : Pin
  async function toggle() {
    setBusy(true)
    try {
      const command = { kind, targetId, pinned: !pinned }
      const { error } = await savePin({ data: { workspaceId: account.active.id, command } })
      if (error) toasts.add({ title: error })
      else await reload()
    } catch {
      toasts.add({ title: 'Could not change your pins.' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      disabled={busy || !shell}
      onClick={toggle}
    >
      <Icon />
    </Button>
  )
}
