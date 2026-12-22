import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ChevronUp, LogOut, UserRound } from 'lucide-react'
import { authRequest } from './account-access'
import { useProject } from './projects'
import { Avatar, AvatarFallback } from './ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from './ui/dropdown-menu'

export function AccountMenu({ onNavigate }: { onNavigate?: () => void }) {
  const { account, view, saveDocumentRef } = useProject()
  const navigate = useNavigate()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  async function signOut() {
    setFailed(false)
    setBusy(true)
    try {
      if (saveDocumentRef.current && !(await saveDocumentRef.current())) {
        setBusy(false)
        onNavigate?.()
        return
      }
      if ((await authRequest('sign-out')).ok) return location.replace('/')
    } catch {
      // A network failure leaves the session open.
    }
    setBusy(false)
    setFailed(true)
  }
  return (
    <div className="min-w-0 flex-1">
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={'Account menu, ' + account.name}
          disabled={busy}
          className="flex h-11 w-full items-center gap-2 rounded-md px-2 text-[13px] font-medium hover:bg-accent aria-expanded:bg-accent"
        >
          <Avatar size="sm">
            <AvatarFallback className="bg-brand/10 text-[10px] font-semibold text-agent">
              {account.name.slice(0, 2).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span className="truncate">{account.name}</span>
          <ChevronUp size={14} className="ml-auto shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" className="w-56">
          <div className="px-2 py-1.5">
            <p className="truncate font-medium">{account.name}</p>
            <p className="truncate text-xs text-muted-foreground">{account.email}</p>
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="gap-2 p-2"
            onClick={() => {
              onNavigate?.()
              void navigate({ to: '/settings', search: { project: view?.current?.id } })
            }}
          >
            <UserRound /> Profile
          </DropdownMenuItem>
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
