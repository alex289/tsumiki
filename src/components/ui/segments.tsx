import { cn } from '@/lib/utils'
import { ToggleGroup, ToggleGroupItem } from './toggle-group'

export const segmentGroup =
  'inline-flex w-fit max-w-full items-center gap-0.5 rounded-md bg-accent p-0.5'
export const segment =
  'inline-flex h-7 shrink-0 items-center justify-center rounded-sm px-3 text-[13px] font-medium text-subtle transition-colors hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-xs'

export function Segments({ className, ...props }: React.ComponentProps<typeof ToggleGroup>) {
  return <ToggleGroup spacing={0.5} className={cn(segmentGroup, className)} {...props} />
}
export function Segment({ className, ...props }: React.ComponentProps<typeof ToggleGroupItem>) {
  return <ToggleGroupItem className={cn(segment, className)} {...props} />
}
