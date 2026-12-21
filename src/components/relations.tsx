import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useProject } from './projects'
import { Button } from './ui/button'
import { fieldClass } from './ui/modal'

const types = [
  { name: 'Blocks', type: 'blocks', reverse: false },
  { name: 'Blocked by', type: 'blocks', reverse: true },
  { name: 'Parent of', type: 'parent', reverse: false },
  { name: 'Sub-issue of', type: 'parent', reverse: true },
  { name: 'Relates to', type: 'relates', reverse: false },
] as const
export function Relations() {
  const { view, send } = useProject()
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (!view?.current || !view.detail) return null
  const { targets, relations, issueId } = view.detail
  const projectId = view.current.id
  async function run(change: () => Promise<string>) {
    setPending(true)
    setError('')
    try {
      await change()
      setAdding(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update relations.')
    } finally {
      setPending(false)
    }
  }
  return (
    <section className="mt-8">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-medium">Relations</h2>
        <Button size="sm" variant="ghost" onClick={() => setAdding(!adding)}>
          {adding ? (
            'Cancel'
          ) : (
            <>
              <Plus />
              Add relation
            </>
          )}
        </Button>
      </div>
      {adding &&
        (targets.length ? (
          <form
            className="flex gap-2 flex-wrap mb-2"
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              const { type, reverse } = types[Number(data.get('type'))]
              void run(() =>
                send({
                  action: 'link',
                  projectId,
                  issueId,
                  type,
                  reverse,
                  targetId: String(data.get('target')),
                }),
              )
            }}
          >
            <select aria-label="Relation type" className={fieldClass + ' max-w-36'} name="type">
              {types.map((t, i) => (
                <option value={i} key={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Related issue"
              className={fieldClass + ' flex-1 min-w-36'}
              name="target"
              required
            >
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.key} · {t.title}
                </option>
              ))}
            </select>
            <Button type="submit" disabled={pending}>
              Link issue
            </Button>
          </form>
        ) : (
          <p className="text-sm text-subtle">Create another issue to link it here.</p>
        ))}
      {relations.map(({ id, label, target }) => (
        <div
          key={id}
          className="border rounded-lg flex gap-2 items-center px-3 py-2 mb-1 text-[13px]"
        >
          <span className="text-subtle min-w-20">{label}</span>
          <Link
            to="/issues"
            search={{ project: target.projectId!, issue: target.id }}
            className="truncate flex-1 hover:underline"
          >
            <span className="font-mono text-xs text-subtle mr-2">{target.key}</span>
            {target.title}
          </Link>
          <span className="hidden sm:inline rounded-full border text-xs px-2 py-0.5">
            {target.status}
          </span>
          <Button
            size="icon-xs"
            variant="ghost"
            disabled={pending}
            aria-label={'Remove relation to ' + target.key}
            onClick={() =>
              run(() => send({ action: 'unlink', projectId, issueId, relationId: id }))
            }
          >
            <X />
          </Button>
        </div>
      ))}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}
