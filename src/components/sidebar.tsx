import { useRef, useState, type ReactElement, type ReactNode } from 'react'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { Link, useHydrated } from '@tanstack/react-router'
import { cn } from '../lib/utils'
import { sidebarWidth, type SidebarPreference } from '../lib/sidebar'
import { Separator } from './ui/separator'
import { Button } from './ui/button'
import { Kbd } from './ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import mark from '../../docs/brand/tsumiki-mark.svg'
import darkMark from '../../docs/brand/tsumiki-mark-dark.svg'

export function SidebarHint({ label, children }: { label?: ReactNode; children: ReactElement }) {
  if (!label) return children
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="right" sideOffset={10}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export type SidebarState = ReturnType<typeof useSidebar>

export function useSidebar(initial: SidebarPreference) {
  const [layout, setLayout] = useState(initial)
  function save(next: SidebarPreference) {
    setLayout(next)
    document.cookie = `tsumiki-sidebar=${next.width}-${next.collapsed ? 'icons' : 'full'}; Path=/; Max-Age=31536000; SameSite=Lax`
  }
  return {
    ...layout,
    toggle: () => save({ ...layout, collapsed: !layout.collapsed }),
    resize: (width: number) => save({ width, collapsed: false }),
  }
}

export function Sidebar({ sidebar, children }: { sidebar: SidebarState; children: ReactNode }) {
  const hydrated = useHydrated()
  const { collapsed, width, toggle, resize } = sidebar
  const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar'
  const [dragWidth, setDragWidth] = useState<number>()
  const offset = useRef(0)
  const current = dragWidth ?? width
  function clamp(value: number) {
    return Math.max(sidebarWidth.min, Math.min(sidebarWidth.max, Math.round(value)))
  }
  return (
    <aside
      className={cn(
        'sticky top-0 z-10 hidden h-dvh shrink-0 border-r bg-muted md:block',
        dragWidth === undefined &&
          'motion-safe:transition-[width] motion-safe:duration-150 motion-safe:ease-out',
      )}
      style={{ width: collapsed ? 64 : current }}
    >
      <div className="flex h-full flex-col gap-3 overflow-x-hidden overflow-y-auto px-3 pt-3 pb-2 [&>*]:shrink-0">
        <div
          className={cn('flex h-10 items-center', collapsed ? 'justify-center' : 'justify-between')}
        >
          {!collapsed && (
            <Link
              to="/"
              className="flex items-center gap-2 pl-2.5 text-lg font-semibold tracking-[-0.03em]"
            >
              <img src={mark} width={22} height={22} className="dark:hidden" alt="" />
              <img src={darkMark} width={22} height={22} className="hidden dark:block" alt="" />
              tsumiki
            </Link>
          )}
          <SidebarHint
            label={
              <>
                {label} <Kbd>Ctrl / ⌘ B</Kbd>
              </>
            }
          >
            <Button
              variant="ghost"
              size="icon-lg"
              disabled={!hydrated}
              aria-expanded={!collapsed}
              aria-label={label}
              aria-keyshortcuts="Control+b Meta+b"
              className="text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={toggle}
            >
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
          </SidebarHint>
        </div>
        {children}
      </div>
      {!collapsed && (
        <Separator
          orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={sidebarWidth.min}
          aria-valuemax={sidebarWidth.max}
          aria-valuenow={current}
          aria-valuetext={current + ' pixels'}
          title="Drag to resize · Double-click to reset"
          tabIndex={hydrated ? 0 : -1}
          className="absolute inset-y-0 -right-1.5 flex touch-none cursor-col-resize justify-center bg-transparent outline-none select-none after:w-0.5 after:transition-colors hover:after:bg-brand/60 focus-visible:after:bg-brand active:after:bg-brand data-[orientation=vertical]:w-3"
          onKeyDown={(event) => {
            const widths: Record<string, number> = {
              ArrowLeft: current - 8,
              ArrowRight: current + 8,
              Home: sidebarWidth.min,
              End: sidebarWidth.max,
              Enter: sidebarWidth.default,
            }
            if (!Object.hasOwn(widths, event.key)) return
            event.preventDefault()
            resize(clamp(widths[event.key]))
          }}
          onDoubleClick={() => resize(sidebarWidth.default)}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return
            event.currentTarget.setPointerCapture(event.pointerId)
            offset.current = event.clientX - width
            setDragWidth(width)
          }}
          onPointerMove={(event) => {
            if (event.isPrimary && event.currentTarget.hasPointerCapture(event.pointerId))
              setDragWidth(clamp(event.clientX - offset.current))
          }}
          onPointerUp={(event) => {
            if (event.isPrimary && event.currentTarget.hasPointerCapture(event.pointerId))
              resize(clamp(event.clientX - offset.current))
          }}
          onLostPointerCapture={() => setDragWidth(undefined)}
        />
      )}
    </aside>
  )
}
