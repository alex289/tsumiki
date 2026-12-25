import { useState } from 'react'
import { Archive } from 'lucide-react'
import { transferVault } from '../lib/doc-api'
import { fileUrl } from '../lib/files'
import type { VaultFiles } from '../lib/zip'
import { useProject } from './projects'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'

export function Vault({ flush }: { flush?: () => Promise<boolean> }) {
  const { view, account, reload } = useProject()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const project = view?.current
  if (!project) return null
  async function transfer(file?: File) {
    if (!project) return
    setBusy(true)
    setMessage('')
    try {
      if (flush && !(await flush()))
        return setMessage('Save your document before transferring the vault.')
      const { packVault, unpackVault } = await import('../lib/zip')
      const vault = file
        ? await unpackVault(new Uint8Array(await file.arrayBuffer()), async (scene) =>
            (await import('./drawing')).previewScene(scene),
          )
        : undefined
      const request = {
        workspaceId: account.active.id,
        projectId: project.id,
        entries: vault?.entries,
      }
      const data = new FormData()
      data.set('request', JSON.stringify(request))
      for (const [key, image] of vault?.images ?? []) data.set(key, new Blob([image]))
      const result = await transferVault({ data })
      if (!result.entries) return setMessage(result.error)
      if (vault) {
        await reload()
        const { entries, skipped } = vault
        setMessage(
          'Imported ' +
            entries.length +
            ' vault entries.' +
            (skipped.length ? ' Skipped unsupported files: ' + skipped.join(', ') : ''),
        )
      } else {
        const images: VaultFiles = new Map()
        for (const entry of result.entries) {
          if (entry.kind !== 'image') continue
          const response = await fetch(fileUrl(entry.file))
          if (!response.ok) return setMessage('Could not load ' + entry.name + '. Try again.')
          images.set(entry.file, new Uint8Array(await response.arrayBuffer()))
        }
        const link = document.createElement('a')
        link.href = URL.createObjectURL(
          new Blob([new Uint8Array(packVault(result.entries, images))], {
            type: 'application/zip',
          }),
        )
        link.download = project.key + '.zip'
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      }
    } catch (error) {
      setMessage(
        error instanceof Error && error.message.startsWith('Vault conflict')
          ? error.message
          : 'Cannot read this vault. Check the ZIP, filenames and sketch data.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button
        variant="outline"
        aria-label="Vault"
        onClick={() => {
          setMessage('')
          setOpen(true)
        }}
      >
        <Archive />
        <span className="@max-4xl/header:sr-only">Vault</span>
      </Button>
      {open && (
        <Modal
          title="Obsidian vault"
          onClose={() => {
            if (!busy) setOpen(false)
          }}
        >
          <div className="grid gap-4 p-5 text-sm">
            <p>
              Transfer docs, folders, sketches and images for {project.name} as a ZIP. Imports stop
              if a file conflicts with an existing title or path. Other attachments are skipped.
            </p>
            <Button variant="outline" disabled={busy} onClick={() => transfer()}>
              Export ZIP
            </Button>
            <div className="grid gap-1.5">
              <Label htmlFor="vault-zip">Import ZIP</Label>
              <Input
                id="vault-zip"
                className="h-auto py-1.5 file:mr-3 file:font-semibold"
                type="file"
                accept=".zip"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void transfer(file)
                }}
              />
            </div>
            <output>{busy ? 'Transferring vault…' : message}</output>
          </div>
        </Modal>
      )}
    </>
  )
}
