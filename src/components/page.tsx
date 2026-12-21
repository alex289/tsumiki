import { useProject } from './projects'
import { useNavigate, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export function Page({
  title,
  project = false,
  issueViews = false,
  tabs,
  actions,
  children,
}: {
  title: string
  project?: boolean
  issueViews?: boolean
  tabs?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  const { view, createProject } = useProject()
  const navigate = useNavigate()
  return (
    <>
      <header className="flex min-h-[63px] flex-wrap items-center gap-2 border-b px-4 py-3.5 md:px-6">
        {project && (
          <>
            <span className="hidden max-w-48 truncate text-muted-foreground md:inline">
              {view?.current?.name ?? 'Tsumiki'}
            </span>
            {view?.projects.length ? (
              <select
                className="max-w-36 bg-background md:hidden"
                aria-label="Project"
                value={view.current?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value === 'new') createProject()
                  else void navigate({ to: '/', search: { project: e.target.value } })
                }}
              >
                {view.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                {view.canManage && <option value="new">+ New project</option>}
              </select>
            ) : null}
            <span className="hidden text-divider sm:inline">/</span>
          </>
        )}
        <h1 className="font-semibold">{title}</h1>
        {tabs}
        {issueViews && (
          <nav aria-label="Issue view" className="ml-4 flex rounded-md bg-accent p-[3px]">
            {(
              [
                ['/', 'Board'],
                ['/issues', 'List'],
              ] as const
            ).map(([to, label]) => (
              <Link
                key={to}
                to={to}
                search={view?.current ? { project: view.current.id } : {}}
                activeOptions={{ exact: true, includeSearch: false }}
                className="rounded-sm px-3 py-1 text-[13px] text-subtle aria-[current=page]:bg-background aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
        {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
      </header>
      {children}
    </>
  )
}

export function EmptyState({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex min-h-[52dvh] flex-col items-center justify-center gap-3 p-6 text-center text-subtle">
      <Icon className="size-8 text-muted-foreground" strokeWidth={1.4} aria-hidden />
      <p>{children}</p>
    </div>
  )
}
