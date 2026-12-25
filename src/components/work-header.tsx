import { cn } from '../lib/utils'
import { BlockScene } from './block-scene'
import { group } from './item-row'

type Stat = { label: string; value?: number | null; dot?: string }

export function WorkHeader({ date, stats }: { date: string; stats: Stat[] }) {
  return (
    <div className={cn(group, '@container overflow-hidden')}>
      <header className="relative isolate flex h-32 flex-col justify-center overflow-hidden bg-tint px-4 @lg:h-40 @lg:px-5">
        <div className="absolute top-0 -right-24 -z-10 w-80 mask-l-from-62% mask-l-to-75% @lg:right-0 @lg:w-[25rem] @lg:mask-l-to-85% @2xl:mask-l-to-100%">
          <BlockScene />
        </div>
        <p className="text-xs text-subtle">{date}</p>
        <h1 className="my-1 text-2xl leading-tight font-semibold tracking-[-0.02em] @lg:text-[28px]">
          My work
        </h1>
        <p className="max-w-44 text-xs text-subtle @lg:max-w-52 @lg:text-sm @2xl:max-w-none">
          Issues and todos from all your workspaces
        </p>
      </header>
      <dl className="grid grid-cols-4 divide-x border-t">
        {stats.map(({ label, value, dot }) => (
          <div key={label} className="grid min-w-0 gap-1.5 px-3 py-3 @lg:px-5 @lg:py-4">
            <dt className="flex items-center gap-1.5 text-xs whitespace-nowrap text-subtle @lg:gap-2 @lg:text-sm">
              {dot && <span aria-hidden className={cn('size-1.5 rounded-full @lg:size-2', dot)} />}
              {label}
            </dt>
            <dd className="text-2xl leading-none font-medium tabular-nums @lg:text-[28px]">
              {value ?? '–'}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
