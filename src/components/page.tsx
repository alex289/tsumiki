import { segmentGroup, segment } from './ui/segments'
import { useProject } from './projects'
import { Link } from '@tanstack/react-router'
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
  const { view } = useProject()
  return (
    <>
      <header className="flex min-h-[63px] flex-wrap items-center gap-2 border-b px-4 py-3.5 md:px-6">
        {project && (
          <>
            <span className="hidden max-w-48 truncate text-muted-foreground md:inline">
              {view?.current?.name ?? 'Tsumiki'}
            </span>
            <span className="hidden text-divider md:inline">/</span>
          </>
        )}
        <h1 className="text-base font-semibold tracking-tight">{title}</h1>
        {tabs}
        {issueViews && (
          <nav aria-label="Issue view" className={segmentGroup + ' ml-3'}>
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
                className={segment}
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
        {actions && (
          <div className="ml-auto flex max-w-full flex-wrap items-center gap-2">{actions}</div>
        )}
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
