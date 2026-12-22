import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState } from 'react'
import { Pencil, PenTool } from 'lucide-react'
import { useProject } from './projects'
import { changeSketch } from '../lib/doc-api'
import { sketchName } from '../lib/sketch'
import { Button } from './ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { folderPath } from './doc-tree'
import { titleKey } from '../lib/docs'

const Drawing = lazy(() => import('./drawing'))
type Item = NonNullable<Awaited<ReturnType<typeof changeSketch>>['item']>

// Lets the surrounding Markdown keep its structure, and this dialog, while a sketch is open.
export const SketchOpen = createContext<(open: boolean) => void>(() => {})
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
  const [open, setOpenState] = useState(false)
  const notifyParent = useContext(SketchOpen)
  const changed = useRef(false)
  function setOpen(value: boolean) {
    changed.current = false
    setOpenState(value)
    if (embed) notifyParent(value)
  }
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
  const folderItems = [
    { value: '', label: 'Project root' },
    ...nodes
      .filter((n) => n.kind === 'folder')
      .map((n) => ({ value: n.id, label: folderPath(nodes, n.id) })),
  ]
  const show = () => {
    // Fetch the latest revision on every open, keeping in-progress edits stable during SSE updates.
    if (name) setItem(undefined)
    setError('')
    setOpen(true)
  }
  const newSketchButton = (
    <Button
      size={compact ? 'icon-xs' : 'sm'}
      aria-label="New sketch"
      variant={compact ? 'ghost' : 'outline'}
      onClick={show}
    >
      <PenTool />
      {!compact && 'New sketch'}
    </Button>
  )
  return (
    <>
      {embed ? (
        <button
          className="my-4 block w-full overflow-hidden rounded-xl border text-left hover:border-brand"
          onClick={show}
        >
          <span className="flex items-center gap-2 px-3 py-2 text-xs">
            <Pencil size={14} />
            <span className="flex-1 truncate font-mono">{ref?.name}</span>
            <span className="rounded-md border px-3 py-1">Edit</span>
          </span>
          {current ? (
            <img
              className="block max-h-[32rem] w-full border-t bg-muted object-contain p-3 dark:bg-white dark:invert"
              alt={current.name}
              src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(current.svg)}
            />
          ) : (
            <span>{error || 'Loading sketch…'}</span>
          )}
        </button>
      ) : name ? (
        <button
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent"
          onClick={show}
        >
          <Pencil size={13} />
          <span className="truncate">{name}</span>
        </button>
      ) : compact ? (
        <Tooltip>
          <TooltipTrigger render={newSketchButton} />
          <TooltipContent>New sketch</TooltipContent>
        </Tooltip>
      ) : (
        newSketchButton
      )}
      {open && (
        <Dialog
          open
          onOpenChange={(value, details) => {
            // Excalidraw uses Escape itself, for example to finish a text element.
            if (details.reason === 'escape-key') return details.cancel()
            if (
              !value &&
              changed.current &&
              !window.confirm('Discard your changes to this sketch?')
            )
              return details.cancel()
            setOpen(value)
          }}
        >
          <DialogContent
            showCloseButton={false}
            className="inset-0 top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-background p-0 text-sm ring-0 sm:max-w-none"
          >
            <div className="flex min-h-15 flex-wrap items-center gap-3 border-b p-3 pr-32">
              <DialogClose render={<Button variant="ghost" size="sm" />}>Cancel</DialogClose>
              <DialogTitle className="truncate font-semibold">{name ?? 'New sketch'}</DialogTitle>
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
                  <Select
                    value={parent}
                    items={folderItems}
                    onValueChange={(value) => setParent(value ?? '')}
                  >
                    <SelectTrigger aria-label="Sketch folder" className="w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {folderItems.map((n) => (
                        <SelectItem key={n.value} value={n.value}>
                          {n.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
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
                  changed={(value) => {
                    changed.current = value
                  }}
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
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
