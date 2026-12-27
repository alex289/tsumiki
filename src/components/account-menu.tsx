import { SidebarHint } from './sidebar'
import { cn } from '../lib/utils'
import { useState } from 'react'
import { useHydrated, useNavigate } from '@tanstack/react-router'
import { ChevronUp, Keyboard, LogOut, Settings, SunMoon } from 'lucide-react'
import { authRequest } from './account-access'
import { unsubscribeFromPush } from '../lib/browser-notifications'
import { managePush } from '../lib/notification-api'
import { useProject } from './projects'
import { UserAvatar } from './user-avatar'
import { Kbd } from './ui/kbd'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from './ui/dropdown-menu'

export function AccountMenu({
  toggleTheme,
  showShortcuts,
  collapsed,
  mobile,
}: {
  toggleTheme: () => void
  showShortcuts: () => void
  collapsed?: boolean
  mobile?: boolean
}) {
  const compact = collapsed || mobile
  const { account, view, saveDocumentRef } = useProject()
  const hydrated = useHydrated()
  const navigate = useNavigate()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  async function signOut() {
    setFailed(false)
    setBusy(true)
    try {
      if (saveDocumentRef.current && !(await saveDocumentRef.current())) {
        setBusy(false)
        return
      }
      const endpoint = await unsubscribeFromPush().catch(() => null)
      if (endpoint)
        await managePush({
          data: { action: 'unsubscribe', workspaceId: account.active.id, endpoint },
        }).catch(() => {})
      if ((await authRequest('sign-out')).ok) return location.replace('/')
    } catch {
      // A network failure leaves the session open.
    }
    setBusy(false)
    setFailed(true)
  }
  return (
    <div className={mobile ? 'shrink-0' : 'min-w-0'}>
      <DropdownMenu>
        <SidebarHint label={collapsed && account.name}>
          <DropdownMenuTrigger
            aria-label={'Account menu, ' + account.name}
            disabled={!hydrated || busy}
            className={cn(
              'flex h-11 w-full items-center gap-2 rounded-md text-[13px] font-medium hover:bg-accent aria-expanded:bg-accent',
              collapsed ? 'w-9 justify-center' : mobile ? 'w-11 justify-center' : 'px-2',
            )}
          >
            <UserAvatar
              size="sm"
              name={account.name}
              image={account.image}
              fallbackClassName="bg-brand/10 text-[10px] font-semibold text-agent"
            />
            {!compact && (
              <>
                <span className="truncate">{account.name}</span>
                <ChevronUp size={14} className="ml-auto shrink-0 text-muted-foreground" />
              </>
            )}
          </DropdownMenuTrigger>
        </SidebarHint>
        <DropdownMenuContent
          side={collapsed ? 'right' : mobile ? 'bottom' : 'top'}
          sideOffset={collapsed ? 16 : 4}
          align={compact ? 'end' : 'start'}
          className="w-56"
        >
          <div className="px-2 py-1.5">
            <p className="truncate font-medium">{account.name}</p>
            <p className="truncate text-xs text-muted-foreground">{account.email}</p>
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="gap-2 p-2"
            onClick={() => {
              void navigate({ to: '/settings', search: { project: view?.current?.id } })
            }}
          >
            <Settings /> Settings
          </DropdownMenuItem>
          <DropdownMenuItem className="gap-2 p-2" onClick={toggleTheme}>
            <SunMoon /> Toggle dark mode
            <Kbd aria-hidden className="ml-auto">
              ⇧ D
            </Kbd>
          </DropdownMenuItem>
          <DropdownMenuItem className="gap-2 p-2 max-md:hidden" onClick={showShortcuts}>
            <Keyboard /> Keyboard shortcuts
            <Kbd aria-hidden className="ml-auto">
              ?
            </Kbd>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="gap-2 p-2" onClick={signOut}>
            <LogOut /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {failed && (
        <p role="alert" className="text-xs text-destructive">
          Could not sign out. Try again.
        </p>
      )}
    </div>
  )
}
