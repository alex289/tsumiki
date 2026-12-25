import { useState } from 'react'
import { Settings2 } from 'lucide-react'
import { categories } from '../lib/project'
import { IconSetting } from './icon-setting'
import { ProjectTile, useProject } from './projects'
import { Modal } from './ui/modal'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

const categoryItems = categories.map((c, i) => ({ value: String(i), label: c }))

function ProjectName() {
  const { view, send } = useProject()
  const [notice, setNotice] = useState<{ error?: string }>()
  const [pending, setPending] = useState(false)
  const project = view!.current!
  return (
    <form
      className="grid gap-1.5 border-b pb-5"
      onSubmit={async (e) => {
        e.preventDefault()
        const name = String(new FormData(e.currentTarget).get('name')).trim()
        if (!name) return setNotice({ error: 'Enter a project name.' })
        setPending(true)
        try {
          await send({ action: 'renameProject', projectId: project.id, name })
          setNotice({})
        } catch (err) {
          setNotice({ error: err instanceof Error ? err.message : 'Could not rename project.' })
        } finally {
          setPending(false)
        }
      }}
    >
      <Label htmlFor="rename-project">Project name</Label>
      <div className="flex gap-2">
        <Input
          id="rename-project"
          name="name"
          defaultValue={project.name}
          required
          maxLength={100}
        />
        <Button type="submit" disabled={pending}>
          Rename
        </Button>
      </div>
      <p className="text-xs text-subtle">The key {project.key} stays the same.</p>
      {notice &&
        (notice.error ? (
          <p role="alert" className="text-destructive">
            {notice.error}
          </p>
        ) : (
          <output className="text-xs text-subtle">Saved</output>
        ))}
    </form>
  )
}

export function ProjectSettings() {
  const { view, send, reload } = useProject()
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (!view?.canManage || !view.current) return null
  const projectId = view.current.id
  const selected = view.statuses.find((s) => s.id === edit)
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="outline"
              size="icon"
              aria-label="Project settings"
              onClick={() => setOpen(true)}
            />
          }
        >
          <Settings2 />
        </TooltipTrigger>
        <TooltipContent>Project settings</TooltipContent>
      </Tooltip>
      {open && (
        <Modal title="Project settings" onClose={() => setOpen(false)}>
          <div className="grid gap-1 p-5">
            <ProjectName key={projectId} />
            <div className="border-b py-5">
              <IconSetting
                key={projectId}
                label="Project icon"
                workspaceId={view.current.workspaceId}
                projectId={projectId}
                icon={view.current.icon}
                saved={reload}
              >
                <ProjectTile id={projectId} large />
              </IconSetting>
            </div>
            <h3 className="mt-4 mb-1 font-medium">Statuses</h3>
            {view.statuses.map((s) => (
              <button
                type="button"
                className="flex items-center gap-2 rounded-md p-2 text-left hover:bg-muted aria-pressed:bg-accent"
                aria-pressed={s === selected}
                key={s.id}
                onClick={() => {
                  setEdit(s.id)
                  setError('')
                }}
              >
                <span className="size-2.5 rounded-full" style={{ background: s.color }} />
                {s.name}
                <span className="ml-auto text-xs text-subtle">{s.category}</span>
              </button>
            ))}
            <form
              className="mt-4 grid gap-3 border-t pt-4"
              key={edit}
              onSubmit={async (e) => {
                e.preventDefault()
                const form = e.currentTarget
                const data = new FormData(form)
                setPending(true)
                try {
                  await send({
                    action: 'status',
                    projectId,
                    statusId: selected?.id,
                    name: String(data.get('name')),
                    color: String(data.get('color')),
                    category: categories[Number(data.get('category'))],
                  })
                  setError('')
                  setEdit('')
                  form.reset()
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Could not save status.')
                } finally {
                  setPending(false)
                }
              }}
            >
              <div className="flex items-end gap-3">
                <div className="grid flex-1 gap-1.5">
                  <Label htmlFor="status-name">Status name</Label>
                  <Input
                    id="status-name"
                    name="name"
                    defaultValue={selected?.name}
                    required
                    maxLength={60}
                  />
                </div>
                <Input
                  aria-label="Status color"
                  className="size-9 shrink-0 cursor-pointer p-1"
                  type="color"
                  name="color"
                  defaultValue={selected?.color ?? '#5b5bd6'}
                />
                <div className="grid gap-1.5">
                  <Label htmlFor="status-category">Category</Label>
                  <Select
                    name="category"
                    defaultValue={String(selected ? categories.indexOf(selected.category) : 1)}
                    items={categoryItems}
                  >
                    <SelectTrigger id="status-category" className="min-w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {categoryItems.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {error && (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                {selected && (
                  <Button variant="ghost" type="button" onClick={() => setEdit('')}>
                    Cancel
                  </Button>
                )}
                <Button type="submit" disabled={pending}>
                  {selected ? 'Save status' : 'Add status'}
                </Button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </>
  )
}
