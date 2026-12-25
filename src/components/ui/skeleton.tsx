import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('rounded-md bg-foreground/6 motion-safe:animate-pulse', className)}
      {...props}
    />
  )
}

// The label is announced, the shapes only hold the place of the content.
function Loading({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <output className={cn('block', className)}>
      <span className="sr-only">{label}</span>
      {children}
    </output>
  )
}

function ListSkeleton({ label, className }: { label: string; className?: string }) {
  return (
    <Loading label={label} className={cn('grid gap-3', className)}>
      {[3, 2].map((rows) => (
        <div key={rows} className="divide-y rounded-xl border bg-card shadow-xs">
          <div className="px-4 py-2.5">
            <Skeleton className="h-4 w-24" />
          </div>
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex h-9 items-center gap-3 px-4 max-md:h-12">
              <Skeleton className="size-4 rounded-full" />
              <Skeleton className={cn('h-3.5', ['w-2/5', 'w-1/3', 'w-1/2'][i])} />
              <Skeleton className="ml-auto h-3.5 w-16" />
            </div>
          ))}
        </div>
      ))}
    </Loading>
  )
}

function DetailSkeleton({ label }: { label: string }) {
  return (
    <Loading label={label} className="p-5">
      <Skeleton className="mb-6 h-7 w-3/4 max-w-lg" />
      {['w-20', 'w-24', 'w-28', 'w-16', 'w-20'].map((width, i) => (
        <div key={i} className="flex h-8 items-center gap-10">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className={cn('h-3.5', width)} />
        </div>
      ))}
      <Skeleton className="mt-6 h-24 w-full max-w-2xl" />
    </Loading>
  )
}

export { DetailSkeleton, ListSkeleton, Skeleton }
