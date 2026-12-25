import { Link } from '@tanstack/react-router'
import { IssueLink } from './issue-link'
import { useProject } from './projects'
import type { ProjectView } from '../server/domain/projects'

type Reference = ProjectView['backlinks'][number]
const card =
  'rounded-lg border p-2.5 hover:bg-muted text-[13px] leading-snug wrap-anywhere shadow-xs'
function Group({ title, links }: { title: string; links: Reference[] }) {
  return (
    <section className="grid gap-2">
      <h2 className="text-xs font-semibold text-subtle">
        {title} · {links.length}
      </h2>
      {links.map((entry) =>
        entry.kind === 'doc' ? (
          <Link
            key={entry.sourceId}
            to="/docs"
            search={{ project: entry.projectId, doc: entry.sourceId }}
            className={card}
          >
            <span className="mb-1 block text-[11px] text-subtle">Doc</span>
            {entry.title}
          </Link>
        ) : (
          entry.issueId && (
            <IssueLink
              key={entry.sourceId}
              projectId={entry.projectId}
              issueId={entry.issueId}
              hash={entry.kind === 'comment' ? 'comment-' + entry.sourceId : undefined}
              className={card}
            >
              <span className="mb-1 block text-[11px] text-subtle">
                {entry.key} · {entry.status}
                {entry.kind === 'comment' && ' · Comment'}
              </span>
              {entry.title}
            </IssueLink>
          )
        ),
      )}
    </section>
  )
}
export function Backlinks({ issue = false }: { issue?: boolean }) {
  const { view } = useProject()
  const links = view?.backlinks ?? []
  if (!issue) return <Group title="Backlinks" links={links} />
  if (!links.length) return null
  const docs = links.filter((link) => link.kind === 'doc')
  const other = links.filter((link) => link.kind !== 'doc')
  return (
    <div className="grid gap-6">
      {!!docs.length && <Group title="Linked docs" links={docs} />}
      {!!other.length && <Group title="Backlinks" links={other} />}
    </div>
  )
}
