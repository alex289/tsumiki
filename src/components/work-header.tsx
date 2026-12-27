import { cn } from '../lib/utils'
import { BlockScene } from './block-scene'
import { group } from './item-row'

// A count with rows leads to its group in the list below.
type Stat = { label: string; value?: number | null; dot?: string; group?: string }

function jump(name: string) {
  const section = document.querySelector('[data-group="' + CSS.escape(name) + '"]')
  section?.scrollIntoView({ block: 'nearest' })
  section?.querySelector<HTMLElement>('[data-item]')?.focus()
}

export function WorkHeader({ date, stats }: { date: string; stats: Stat[] }) {
  return (
    <div className={cn(group, 'overflow-hidden')}>
      <div className="relative isolate flex flex-wrap items-center gap-x-8 bg-tint @2xl:h-20">
        <header className="relative flex w-full items-baseline gap-2.5 overflow-hidden px-4 py-2.5 @2xl:static @2xl:w-auto">
          <div className="absolute right-0 -bottom-2 -z-10 w-36 mask-l-from-45% @2xl:w-60">
            <BlockScene />
          </div>
          <h1 className="text-lg leading-tight font-semibold tracking-[-0.02em]">My work</h1>
          <p className="text-xs text-subtle">{date}</p>
        </header>
        <dl className="grid w-full grid-cols-4 divide-x border-t bg-card @2xl:flex @2xl:divide-x-0 @2xl:w-auto @2xl:gap-1 @2xl:border-0 @2xl:bg-transparent">
          {stats.map(({ label, value, dot, group }) => (
            <div
              key={label}
              className="relative flex min-w-0 flex-col-reverse gap-x-2 px-3 py-1.5 first:pl-4 has-[button]:hover:bg-foreground/5 @2xl:flex-row-reverse @2xl:items-baseline @2xl:rounded-md @2xl:px-2.5 @2xl:first:pl-2.5"
            >
              <dt className="flex items-baseline gap-1.5 text-xs whitespace-nowrap text-subtle">
                {dot && (
                  <span
                    aria-hidden
                    className={cn('size-1.5 shrink-0 self-center rounded-full', dot)}
                  />
                )}
                {label}
              </dt>
              <dd className="text-lg leading-tight font-medium tabular-nums">
                {group && value ? (
                  <button
                    type="button"
                    aria-label={value + ', go to ' + label}
                    className="after:absolute after:inset-0 after:rounded-md"
                    onClick={() => jump(group)}
                  >
                    {value}
                  </button>
                ) : (
                  (value ?? '–')
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}
