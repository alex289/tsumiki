import { ChevronLeft, ChevronRight } from 'lucide-react'
import { DayPicker } from 'react-day-picker'
import { cn } from '@/lib/utils'
import { buttonVariants } from './button'

// The single-date variant of the shadcn base-nova calendar.
export function Calendar({
  className,
  classNames,
  ...props
}: React.ComponentProps<typeof DayPicker>) {
  const button = buttonVariants({ variant: 'ghost', size: 'icon' })
  return (
    <DayPicker
      data-slot="calendar"
      showOutsideDays
      weekStartsOn={1}
      className={cn('w-fit p-2', className)}
      classNames={{
        months: 'relative flex flex-col gap-4',
        month: 'flex w-full flex-col gap-2',
        nav: 'absolute inset-x-0 top-0 flex items-center justify-between',
        button_previous: button,
        button_next: button,
        month_caption: 'flex h-8 items-center justify-center px-8 font-medium',
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        weekday: 'flex-1 text-xs font-normal text-muted-foreground',
        week: 'mt-1 flex',
        day: 'group/day size-9 p-0 text-center',
        day_button: cn(
          button,
          'size-9 font-normal tabular-nums group-data-[today]/day:bg-accent group-data-[today]/day:font-semibold group-data-[selected]/day:bg-primary group-data-[selected]/day:text-primary-foreground',
        ),
        outside: 'text-muted-foreground',
        disabled: 'opacity-50',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) => (orientation === 'left' ? <ChevronLeft /> : <ChevronRight />),
      }}
      {...props}
    />
  )
}
