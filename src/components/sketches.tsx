import { lazy, Suspense, useEffect, useState } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Pencil, PenTool } from 'lucide-react'
import { useProject } from './projects'
import { changeSketch } from '../lib/doc-api'
import { sketchName } from '../lib/sketch'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { fieldClass } from './ui/modal'
import { folderPath } from './doc-tree'
import { titleKey } from '../lib/docs'

const Drawing = lazy(() => import('./drawing'))
type Item = NonNullable<Awaited<ReturnType<typeof changeSketch>>['item']>

export function Sketch({
  name,
  embed = false,
  compact = false,
}: {
  name?: string
  embed?: boolean
  compact?: boolean
}) {
  const { view, account, reload } = useProject()
  const ref = name ? view?.sketches.find((s) => titleKey(s.name) === titleKey(name)) : undefined
  const [open, setOpen] = useState(false)
  const [item, setItem] = useState<Item>()
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const [parent, setParent] = useState(view?.library?.selected?.parentId ?? '')
  const workspaceId = account.active.id
  const projectId = view?.current?.id
  const id = ref?.id
  const revision = ref?.revision
  useEffect(() => {
    if (!id || !projectId || (!open && !embed)) return
    let active = true
    changeSketch({ data: { workspaceId, projectId, action: 'read', id } }).then(
      (result) => {
        if (!active) return
        if (result.item) setItem((old) => (open && old?.id === id ? old : result.item))
        else setError(result.error)
      },
      () => {
        if (active) setError('Could not open sketch.')
      },
    )
    return () => {
      active = false
    }
  }, [workspaceId, projectId, id, revision, open, embed])
  if (!projectId) return null
  if (name && !ref) return <span className="text-subtle">Missing sketch · {name}</span>
  const current = item?.id === id ? item : undefined
  const nodes = view?.library?.nodes ?? []
  const show = () => {
    // Fetch the latest revision on every open, keeping in-progress edits stable during SSE updates.
    if (name) setItem(undefined)
    setError('')
    setOpen(true)
  }
  return (
    <>
      {embed ? (
        <button
          className="block my-4 w-full text-left rounded-xl border overflow-hidden hover:border-brand"
          onClick={show}
        >
          <span className="flex items-center gap-2 px-3 py-2 text-xs">
            <Pencil size={14} />
            <span className="truncate font-mono flex-1">{ref?.name}</span>
            <span className="rounded-md border px-3 py-1">Edit</span>
          </span>
          {current ? (
            <img
              className="block w-full max-h-[32rem] object-contain border-t bg-muted p-3 dark:invert dark:bg-white"
              alt={current.name}
              src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(current.svg)}
            />
          ) : (
            <span>{error || 'Loading sketch…'}</span>
          )}
        </button>
      ) : name ? (
        <button
          className="flex items-center w-full text-left gap-2 px-2 py-1.5 hover:bg-accent rounded-md"
          onClick={show}
        >
          <Pencil size={13} />
          <span className="truncate">{name}</span>
        </button>
      ) : (
        <Button
          size={compact ? 'icon-xs' : 'sm'}
          title="New sketch"
          aria-label="New sketch"
          variant={compact ? 'ghost' : 'outline'}
          onClick={show}
        >
          <PenTool />
          {!compact && 'New sketch'}
        </Button>
      )}
      {open && (
        <Dialog.Root open onOpenChange={(value) => setOpen(value)}>
          <Dialog.Portal>
            <Dialog.Backdrop className="fixed inset-0 z-40 bg-background" />
            <Dialog.Popup className="fixed inset-0 z-50 bg-background flex flex-col text-sm">
              <div className="flex items-center gap-3 p-3 pr-32 min-h-15 flex-wrap border-b">
                <Dialog.Close className="text-subtle hover:underline">Cancel</Dialog.Close>
                <Dialog.Title className="font-semibold truncate">
                  {name ?? 'New sketch'}
                </Dialog.Title>
                {name ? (
                  <code className="truncate text-xs">![[{name}]]</code>
                ) : (
                  <>
                    <Input
                      aria-label="Sketch name"
                      className="max-w-52"
                      placeholder="Sketch name"
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                    />
                    <select
                      aria-label="Sketch folder"
                      className={fieldClass + ' max-w-48'}
                      value={parent}
                      onChange={(e) => setParent(e.target.value)}
                    >
                      <option value="">Project root</option>
                      {nodes
                        .filter((n) => n.kind === 'folder')
                        .map((n) => (
                          <option key={n.id} value={n.id}>
                            {folderPath(nodes, n.id)}
                          </option>
                        ))}
                    </select>
                  </>
                )}
              </div>
              {error && (
                <p role="alert" className="px-4 py-2 text-destructive">
                  {error}
                </p>
              )}
              {(!name || current) && (
                <Suspense fallback={<output>Loading editor…</output>}>
                  <Drawing
                    scene={current?.scene}
                    save={async (drawing) => {
                      const parsed = sketchName.safeParse(
                        title.trim().replace(/\.excalidraw$/i, '') + '.excalidraw',
                      )
                      if (!current && !parsed.success) {
                        setError('Enter a sketch name without slashes or brackets.')
                        return
                      }
                      const scope = { workspaceId, projectId, ...drawing }
                      const result = await changeSketch({
                        data: current
                          ? { ...scope, action: 'save', id: current.id, revision: current.revision }
                          : {
                              ...scope,
                              action: 'create',
                              name: parsed.data!,
                              parentId: parent || null,
                            },
                      })
                      if (!result.item) {
                        setError(result.error)
                        return
                      }
                      setItem(result.item)
                      setTitle('')
                      setOpen(false)
                      await reload()
                    }}
                  />
                </Suspense>
              )}
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  )
}
