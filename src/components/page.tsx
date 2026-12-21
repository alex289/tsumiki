import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export function Page({
  title,
  project = false,
  issueViews = false,
  children,
}: {
  title: string
  project?: boolean
  issueViews?: boolean
  children: ReactNode
}) {
  return (
    <>
      <header className="flex min-h-[63px] flex-wrap items-center gap-2 border-b px-4 py-3.5 md:px-6">
        {project && (
          <>
            <span className="hidden text-muted-foreground sm:inline">Tsumiki</span>
            <span className="hidden text-divider sm:inline">/</span>
          </>
        )}
        <h1 className="font-semibold">{title}</h1>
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
                activeOptions={{ exact: true }}
                className="rounded-sm px-3 py-1 text-[13px] text-subtle aria-[current=page]:bg-background aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
      </header>
      {children}
    </>
  )
}

export function EmptyState({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex min-h-[52dvh] flex-col items-center justify-center gap-3 text-subtle">
      <Icon className="size-8 text-muted-foreground" strokeWidth={1.4} aria-hidden />
      <p>{children}</p>
    </div>
  )
}
