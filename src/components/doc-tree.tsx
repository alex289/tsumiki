import { Sketch } from './sketches'
import { useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { ChevronRight, Ellipsis, FileText, Folder, FilePlus2, FolderPlus, Plus } from 'lucide-react'
import type { ProjectView } from '../server/domain/projects'
import { docRequest } from '../lib/docs'
import { changeDoc } from '../lib/doc-api'
import { useProject } from './projects'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Modal } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

type Node = NonNullable<ProjectView['library']>['nodes'][number]
type Edit = { kind: Node['kind']; node?: Node }
export function folderPath(nodes: Node[], parentId: string | null) {
  const path = []
  while (parentId) {
    const folder = nodes.find((n) => n.id === parentId)
    if (!folder) break
    path.unshift(folder.title)
    parentId = folder.parentId
  }
  return path.join(' / ')
}

export function DocActions({ compact = false }: { compact?: boolean }) {
  const [edit, setEdit] = useState<Edit>()
  const { view } = useProject()
  if (!view?.library) return null
  const folderBtn = (
    <Button
      size={compact ? 'icon-xs' : 'sm'}
      variant={compact ? 'ghost' : 'outline'}
      aria-label="New folder"
      onClick={() => setEdit({ kind: 'folder' })}
    >
      <FolderPlus />
      {!compact && 'New folder'}
    </Button>
  )
  const docBtn = (
    <Button
      size={compact ? 'icon-xs' : 'sm'}
      variant={compact ? 'ghost' : 'default'}
      aria-label="New doc"
      onClick={() => setEdit({ kind: 'doc' })}
    >
      {compact ? (
        <Plus />
      ) : (
        <>
          <FilePlus2 />
          New doc
        </>
      )}
    </Button>
  )
  return (
    <>
      <Sketch compact={compact} />
      {compact ? (
        <>
          <Tooltip>
            <TooltipTrigger render={folderBtn} />
            <TooltipContent>New folder</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger render={docBtn} />
            <TooltipContent>New doc</TooltipContent>
          </Tooltip>
        </>
      ) : (
        <>
          {folderBtn}
          {docBtn}
        </>
      )}
      {edit && <NodeForm edit={edit} close={() => setEdit(undefined)} />}
    </>
  )
}

export function DocTree({ compact = false }: { compact?: boolean }) {
  const { view } = useProject()
  const { doc } = useSearch({ from: '__root__' })
  const [edit, setEdit] = useState<Edit>()
  if (!view?.library || !view.current) return null
  const { nodes } = view.library
  const project = view.current.id
  function branch(parent: string | null) {
    return (
      <>
        {nodes
          .filter((n) => n.parentId === parent)
          .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'folder' ? -1 : 1))
          .map((node) => {
            const selected = doc === node.id
            const more = (
              <Button
                size={compact ? 'icon-xs' : 'icon'}
                variant="ghost"
                className="shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={'Rename or move ' + node.title}
                onClick={() => setEdit({ kind: node.kind, node })}
              >
                <Ellipsis />
              </Button>
            )
            return node.kind === 'folder' ? (
              <details key={node.id} open className="group/folder relative">
                <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-sm py-2 pr-9 pl-1 font-medium hover:bg-muted">
                  <ChevronRight size={14} className="shrink-0 group-open/folder:rotate-90" />
                  <Folder size={15} className="shrink-0 text-subtle" />
                  <span className="truncate">{node.title}</span>
                </summary>
                <div className="absolute top-0.5 right-0">{more}</div>
                <div className="ml-2.5 border-l pl-2">{branch(node.id)}</div>
              </details>
            ) : (
              <div
                key={node.id}
                className={
                  'flex items-center rounded-sm ' +
                  (selected ? 'bg-brand/10 font-medium text-agent' : 'hover:bg-muted')
                }
              >
                <Link
                  to="/docs"
                  search={{ project, doc: node.id }}
                  className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-2"
                >
                  <FileText size={15} className="shrink-0 text-muted-foreground" />
                  <span className="truncate">{node.title}</span>
                </Link>
                {more}
              </div>
            )
          })}
        {view?.sketches
          .filter((s) => s.parentId === parent)
          .map((s) => (
            <Sketch key={s.id} name={s.name} />
          ))}
      </>
    )
  }
  return (
    <nav
      aria-label="Document tree"
      className={compact ? 'mb-5 border-b pb-4 text-[13px]' : undefined}
    >
      {compact && (
        <div className="mb-1 flex items-center text-xs font-medium text-subtle">
          <span className="mr-auto">Project files</span>
          <DocActions compact />
        </div>
      )}
      <div className={compact ? 'max-h-[36dvh] overflow-auto' : undefined}>{branch(null)}</div>
      {edit && <NodeForm edit={edit} close={() => setEdit(undefined)} />}
    </nav>
  )
}

function NodeForm({ edit: { kind, node }, close }: { edit: Edit; close: () => void }) {
  const { view, account, reload } = useProject()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!view?.library || !view.current) return null
  const { nodes, selected } = view.library
  const projectId = view.current.id
  const action = node ? 'Rename or move ' + kind : 'New ' + kind
  const folderItems = [
    { value: '', label: 'Project root' },
    ...nodes
      .filter((n) => n.kind === 'folder' && n.id !== node?.id)
      .map((n) => ({ value: n.id, label: folderPath(nodes, n.id) })),
  ]
  return (
    <Modal title={action} onClose={close}>
      <form
        className="grid gap-4 p-5"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          // An autosave raises the revision while this form is open. Only a changed name or folder conflicts.
          const current = nodes.find((n) => n.id === node?.id)
          const revision =
            current?.title === node?.title && current?.parentId === node?.parentId
              ? current?.revision
              : node?.revision
          const props = { title: data.get('title'), parentId: data.get('parentId') || null }
          const parsed = docRequest.safeParse({
            workspaceId: account.active.id,
            projectId,
            command: node
              ? { ...props, action: 'organize', id: node.id, revision }
              : { ...props, action: 'create', kind },
          })
          if (!parsed.success) return setError('Enter a name without square brackets.')
          setBusy(true)
          try {
            const result = await changeDoc({ data: parsed.data })
            if ('error' in result) return setError(result.error)
            await reload()
            close()
            if (kind === 'doc' && !node)
              await navigate({ to: '/docs', search: { project: projectId, doc: result.id } })
          } catch {
            setError('Unable to save. Try again.')
          } finally {
            setBusy(false)
          }
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="node-title">{kind === 'doc' ? 'Doc title' : 'Folder name'}</Label>
          <Input id="node-title" name="title" defaultValue={node?.title} required />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="node-parent">Parent folder</Label>
          <Select
            name="parentId"
            defaultValue={(node ? node.parentId : selected?.parentId) ?? ''}
            items={folderItems}
          >
            <SelectTrigger id="node-parent" className="w-full">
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
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button className="justify-self-end" type="submit" disabled={busy}>
          {node ? 'Save changes' : 'Create ' + kind}
        </Button>
      </form>
    </Modal>
  )
}
