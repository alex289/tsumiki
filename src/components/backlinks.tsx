import { Link } from '@tanstack/react-router'
import { FileText } from 'lucide-react'
import { IssueLink } from './issue-link'
import { useProject } from './projects'
import type { ProjectView } from '../server/domain/projects'

type Reference = ProjectView['backlinks'][number]
const row =
  'flex min-h-8 items-center gap-2 rounded-md px-2 text-[13px] transition-colors hover:bg-accent max-md:min-h-10'
function Group({ title, links }: { title: string; links: Reference[] }) {
  return (
    <section className="@container">
      <h2 className="mb-1 text-xs font-semibold text-subtle">
        {title} · {links.length}
      </h2>
      {/* A popular page must not push everything below it out of sight. */}
      <div className="grid max-h-68 grid-cols-1 overflow-y-auto [scrollbar-width:thin]">
        {links.map((entry) =>
          entry.kind === 'doc' ? (
            <Link
              key={entry.sourceId}
              to="/docs"
              search={{ project: entry.projectId, doc: entry.sourceId }}
              className={row}
            >
              <FileText size={14} aria-label="Doc" className="shrink-0 text-subtle" />
              <span className="truncate">{entry.title}</span>
            </Link>
          ) : (
            entry.issueId && (
              <IssueLink
                key={entry.sourceId}
                projectId={entry.projectId}
                issueId={entry.issueId}
                hash={entry.kind === 'comment' ? 'comment-' + entry.sourceId : undefined}
                className={row}
              >
                <span className="shrink-0 font-mono text-xs text-subtle">{entry.key}</span>
                <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                <span className="hidden shrink-0 text-xs text-subtle @2xs:inline">
                  {entry.status}
                  {entry.kind === 'comment' && ' · Comment'}
                </span>
              </IssueLink>
            )
          ),
        )}
      </div>
    </section>
  )
}
export function Backlinks({ issue = false }: { issue?: boolean }) {
  const { view } = useProject()
  const links = view?.backlinks ?? []
  if (!issue)
    return (
      <div className="mb-6">
        <Group title="Backlinks" links={links} />
      </div>
    )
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
