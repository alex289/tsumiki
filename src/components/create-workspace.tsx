import { useRef, useState, type FormEvent, type RefObject } from 'react'
import { updateAccount } from '../lib/account'
import { actionSchema } from '../lib/workspace'
import { useProject } from './projects'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Label } from './ui/label'

// Both creating and switching change the active workspace. Drop stale project and item IDs.
export function enterWorkspace() {
  const { pathname, search, hash } = location
  // A hash-only navigation would leave the old session on screen.
  if (!search || pathname === '/authorize') return location.reload()
  location.replace(pathname + (pathname === '/settings' ? hash : ''))
}

export function CreateWorkspace({
  close,
  trigger,
}: {
  close: () => void
  trigger: RefObject<HTMLButtonElement | null>
}) {
  const { saveDocumentRef } = useProject()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const result = actionSchema.safeParse({ action: 'create', name: input.current?.value })
    if (!result.success) return setError('Enter a workspace name.')
    setBusy(true)
    setError('')
    try {
      if (saveDocumentRef.current && !(await saveDocumentRef.current())) {
        setError('Could not save your document. Resolve the changes before creating a workspace.')
      } else {
        const response = await updateAccount({ data: result.data })
        if (!response.error) return enterWorkspace()
        setError(response.error)
      }
    } catch {
      setError('Unable to create the workspace. Please try again.')
    }
    setBusy(false)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <DialogContent
        initialFocus={input}
        finalFocus={trigger}
        showCloseButton={!busy}
        className="gap-5 p-5 sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Create workspace</DialogTitle>
          <DialogDescription>
            You’ll switch to the new workspace. Invite others from the workspace menu when you’re
            ready.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-5" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="workspace-name">Workspace name</Label>
            <Input
              ref={input}
              id="workspace-name"
              name="name"
              required
              maxLength={100}
              disabled={busy}
              placeholder="Design team"
            />
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Creating…' : 'Create workspace'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
