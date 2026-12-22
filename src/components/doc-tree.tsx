import { Sketch } from './sketches'
import { useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { ChevronRight, Ellipsis, FilePlus2, FolderPlus, Plus } from 'lucide-react'
import type { ProjectView } from '../server/domain/projects'
import { docRequest } from '../lib/docs'
import { changeDoc } from '../lib/doc-api'
import { useProject } from './projects'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Modal, fieldClass } from './ui/modal'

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
  return (
    <>
      <Sketch compact={compact} />
      <Button
        size={compact ? 'icon-xs' : 'sm'}
        variant={compact ? 'ghost' : 'outline'}
        aria-label="New folder"
        title="New folder"
        onClick={() => setEdit({ kind: 'folder' })}
      >
        <FolderPlus />
        {!compact && 'New folder'}
      </Button>
      <Button
        size={compact ? 'icon-xs' : 'sm'}
        variant={compact ? 'ghost' : 'default'}
        aria-label="New doc"
        title="New doc"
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
      {edit && <NodeForm edit={edit} close={() => setEdit(undefined)} />}
    </>
  )
}

export function DocTree() {
  const { view } = useProject()
  const { doc } = useSearch({ from: '__root__' })
  const [edit, setEdit] = useState<Edit>()
  if (!view?.library || !view.current) return null
  const { nodes } = view.library
  const project = view.current.id
  function branch(parent: string | null) {
    return (
      <>
        {' '}
        {nodes
          .filter((n) => n.parentId === parent)
          .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'folder' ? -1 : 1))
          .map((node) => {
            const selected = doc === node.id
            const more = (
              <Button
                size="icon-xs"
                variant="ghost"
                className="shrink-0 md:opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100"
                aria-label={'Rename or move ' + node.title}
                onClick={() => setEdit({ kind: node.kind, node })}
              >
                <Ellipsis />
              </Button>
            )
            return node.kind === 'folder' ? (
              <details key={node.id} open className="relative group/folder">
                <summary className="flex items-center gap-1 list-none py-1.5 pl-1 pr-6 rounded-md cursor-pointer hover:bg-accent">
                  <ChevronRight size={14} className="shrink-0 group-open/folder:rotate-90" />
                  <span className="truncate">{node.title}</span>
                </summary>
                <div className="group/row absolute top-1 right-0">{more}</div>
                <div className="pl-4">{branch(node.id)}</div>
              </details>
            ) : (
              <div
                key={node.id}
                className={
                  'group/row flex items-center rounded-md ' +
                  (selected ? 'text-agent bg-brand/10 font-medium' : 'hover:bg-accent')
                }
              >
                <Link
                  to="/docs"
                  search={{ project, doc: node.id }}
                  className="py-1.5 pl-2 min-w-0 flex-1 truncate"
                >
                  {node.title}
                </Link>
                {more}
              </div>
            )
          })}{' '}
        {view?.sketches
          .filter((s) => s.parentId === parent)
          .map((s) => (
            <Sketch key={s.id} name={s.name} />
          ))}
      </>
    )
  }
  return (
    <nav aria-label="Document tree" className="border-t pt-3 text-[13px]">
      <div className="flex items-center mb-1 pl-2 text-xs text-subtle">
        <span className="mr-auto">Docs</span>
        {doc && <DocActions compact />}
      </div>
      {branch(null)}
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
        <label htmlFor="node-title">
          {kind === 'doc' ? 'Doc title' : 'Folder name'}
          <Input id="node-title" name="title" defaultValue={node?.title} required />
        </label>
        <label>
          Parent folder
          <select
            className={fieldClass}
            name="parentId"
            defaultValue={(node ? node.parentId : selected?.parentId) ?? ''}
          >
            <option value="">Project root</option>
            {nodes
              .filter((n) => n.kind === 'folder' && n.id !== node?.id)
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {folderPath(nodes, n.id)}
                </option>
              ))}
          </select>
        </label>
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
