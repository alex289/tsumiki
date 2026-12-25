import { Link, useSearch } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { ProjectTile, useIssueLayout, useProject } from './projects'
import { segment, segmentGroup } from './ui/segments'

const header = 'flex min-h-[52px] flex-wrap items-center gap-2 border-b px-4 py-2 md:px-5'

export function Page({
  title,
  hint,
  tabs,
  actions,
  children,
}: {
  title: string
  hint?: string
  tabs?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <>
      <header className={header}>
        <h1 className="text-base font-semibold tracking-tight">{title}</h1>
        {hint && <p className="ml-1 text-[13px] text-subtle max-sm:hidden">{hint}</p>}
        {tabs}
        {actions && (
          <div className="ml-auto flex max-w-full flex-wrap items-center gap-2">{actions}</div>
        )}
      </header>
      {children}
    </>
  )
}

const tab =
  'inline-flex h-8 items-center rounded-md px-2.5 text-[13px] font-medium text-subtle transition-colors hover:bg-muted hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-foreground'

// Issues and docs of one project share this header.
export function ProjectPage({
  section,
  views,
  actions,
  children,
}: {
  section: 'issues' | 'docs'
  // Sits next to the sections if there is room, otherwise on a line of its own.
  views?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  const { view, shell } = useProject()
  const search = useSearch({ from: '__root__' })
  const layout = useIssueLayout()
  const project = shell?.projects.find((p) => p.id === search.project) ?? view?.current
  if (!project) return children
  return (
    <>
      <header className={header + ' @container/header shrink-0'}>
        <span className="max-md:hidden">
          <ProjectTile id={project.id} large />
        </span>
        {/* The bar at the top already names the project on small screens. */}
        <h1 className="max-w-64 truncate text-base font-semibold tracking-tight max-md:sr-only">
          {project.name}
        </h1>
        <nav aria-label="Project" className="flex gap-1 md:ml-3">
          <Link
            to={layout}
            search={{ project: project.id }}
            className={tab}
            aria-current={section === 'issues' ? 'page' : undefined}
          >
            Issues
          </Link>
          <Link
            to="/docs"
            search={{ project: project.id }}
            className={tab}
            aria-current={section === 'docs' ? 'page' : undefined}
          >
            Docs
          </Link>
        </nav>
        {views && (
          <div className="order-last w-full min-w-0 @3xl/header:order-none @3xl/header:w-auto @3xl/header:flex-1 @3xl/header:border-l @3xl/header:pl-2">
            {views}
          </div>
        )}
        <div className="ml-auto flex max-w-full flex-wrap items-center gap-2">
          {section === 'issues' && (
            <nav aria-label="Issue view" className={segmentGroup}>
              {(
                [
                  ['/board', 'Board'],
                  ['/issues', 'List'],
                ] as const
              ).map(([to, label]) => (
                <Link
                  key={to}
                  to={to}
                  search={{ project: project.id, saved: search.saved }}
                  activeOptions={{ exact: true, includeSearch: false }}
                  className={segment}
                >
                  {label}
                </Link>
              ))}
            </nav>
          )}
          {actions}
        </div>
      </header>
      {children}
    </>
  )
}

export function EmptyState({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex min-h-[52dvh] flex-col items-center justify-center gap-3 p-6 text-center text-subtle">
      {/* Three blocks stacked like the logo, turned upside down. */}
      <span aria-hidden className="mb-2 grid grid-cols-2 gap-1.5">
        <span className="col-span-2 grid size-12 place-items-center justify-self-center rounded-xl border bg-card text-brand shadow-xs dark:text-agent">
          <Icon className="size-5" strokeWidth={1.6} />
        </span>
        <span className="size-12 rounded-xl bg-brand/20" />
        <span className="size-12 rounded-xl bg-brand/10" />
      </span>
      <p className="max-w-sm text-balance">{children}</p>
    </div>
  )
}
