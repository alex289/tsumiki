import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { IssueLink } from './issue-link'
import { useProject } from './projects'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

const types = [
  { name: 'Blocks', type: 'blocks', reverse: false },
  { name: 'Blocked by', type: 'blocks', reverse: true },
  { name: 'Parent of', type: 'parent', reverse: false },
  { name: 'Sub-issue of', type: 'parent', reverse: true },
  { name: 'Relates to', type: 'relates', reverse: false },
] as const
const typeItems = types.map((t, i) => ({ value: String(i), label: t.name }))

export function Relations() {
  const { view, send } = useProject()
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (!view?.current || !view.detail) return null
  const { targets, relations, issueId } = view.detail
  const projectId = view.current.id
  const targetItems = targets.map((t) => ({ value: t.id, label: t.key + ' · ' + t.title }))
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
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[13px] font-medium text-subtle">Relations</h2>
        <Button
          size="sm"
          variant="ghost"
          className="-mr-2.5 text-subtle"
          onClick={() => setAdding(!adding)}
        >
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
            className="mb-2 flex flex-wrap gap-2"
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
            <Select name="type" defaultValue="0" items={typeItems}>
              <SelectTrigger aria-label="Relation type" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {typeItems.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select name="target" defaultValue={targetItems[0]?.value} required items={targetItems}>
              <SelectTrigger aria-label="Related issue" className="min-w-36 flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {targetItems.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
          className="mb-1.5 flex items-center gap-2 rounded-lg border bg-card py-1.5 pr-1.5 pl-3 text-[13px]"
        >
          <span className="shrink-0 text-subtle">{label}</span>
          <IssueLink
            projectId={target.projectId!}
            issueId={target.id}
            className="min-w-0 flex-1 truncate hover:underline"
          >
            <span className="mr-2 font-mono text-xs text-subtle">{target.key}</span>
            {target.title}
          </IssueLink>
          <Badge variant="outline" className="hidden font-normal sm:inline-flex">
            {target.status}
          </Badge>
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
