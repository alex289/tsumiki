import { useState } from 'react'
import { Settings2 } from 'lucide-react'
import { categories } from '../lib/project'
import { useProject } from './projects'
import { Modal, fieldClass } from './ui/modal'
import { Button } from './ui/button'
import { Input } from './ui/input'

export function StatusSettings() {
  const { view, send } = useProject()
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (!view?.canManage || !view.current) return null
  const projectId = view.current.id
  const selected = view.statuses.find((s) => s.id === edit)
  return (
    <>
      <Button
        variant="outline"
        size="icon"
        aria-label="Manage statuses"
        title="Manage statuses"
        onClick={() => setOpen(true)}
      >
        <Settings2 />
      </Button>
      {open && (
        <Modal title="Project statuses" onClose={() => setOpen(false)}>
          <div className="p-5 grid gap-1">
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
              className="mt-4 border-t pt-4 grid gap-3"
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
                <label htmlFor="status-name" className="grid gap-1 flex-1">
                  Status name
                  <Input
                    id="status-name"
                    name="name"
                    defaultValue={selected?.name}
                    required
                    maxLength={60}
                  />
                </label>
                <input
                  aria-label="Status color"
                  className="size-8 bg-background"
                  type="color"
                  name="color"
                  defaultValue={selected?.color ?? '#5b5bd6'}
                />
                <label className="grid gap-1">
                  Category
                  <select
                    name="category"
                    className={fieldClass}
                    defaultValue={selected ? categories.indexOf(selected.category) : 1}
                  >
                    {categories.map((c, i) => (
                      <option key={c} value={i}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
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
