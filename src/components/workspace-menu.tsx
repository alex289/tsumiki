import { SidebarHint } from './sidebar'
import { cn } from '../lib/utils'
import { ProjectTile, useProject, useSwitchProject } from './projects'
import { useHydrated, useNavigate, useRouterState } from '@tanstack/react-router'
import { BarChart3, Check, ChevronsUpDown, Plus, User, UserPlus } from 'lucide-react'
import { useRef, useState } from 'react'
import { CreateWorkspace, enterWorkspace } from './create-workspace'
import { updateAccount } from '../lib/account'
import type { Account } from '../server/domain/workspaces'
import { IconImage } from './icon-image'
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

// Without an uploaded icon, the personal workspace shows its owner's image, or a person icon without
// one or while it cannot load.
export function WorkspaceTile({
  workspace,
  image,
}: {
  workspace: Account['workspaces'][number]
  image: string | null
}) {
  return (
    <IconImage icon={workspace.icon} className="size-[26px] rounded-[7px]">
      <Avatar className="size-[26px] rounded-[7px] after:hidden">
        {workspace.personalOwnerId && image && (
          <AvatarImage src={image} alt="" referrerPolicy="no-referrer" className="rounded-[7px]" />
        )}
        <AvatarFallback className="rounded-[7px] bg-brand/12 text-[11px] font-semibold text-agent">
          {workspace.personalOwnerId ? (
            <User aria-hidden size={15} />
          ) : (
            workspace.name.slice(0, 2).toUpperCase()
          )}
        </AvatarFallback>
      </Avatar>
    </IconImage>
  )
}

function WorkspaceLabel({
  workspace,
  image,
  compact,
}: {
  workspace: Account['workspaces'][number]
  image: string | null
  compact?: boolean
}) {
  return (
    <>
      <WorkspaceTile workspace={workspace} image={image} />
      {!compact && (
        <span className="min-w-0 flex-1 text-left leading-tight">
          <span className="block truncate text-[13px] font-semibold">{workspace.name}</span>
          <span className="block text-[11px] text-muted-foreground">
            {workspace.personalOwnerId
              ? 'Only you'
              : workspace.count === 1
                ? '1 member'
                : workspace.count + ' members'}
          </span>
        </span>
      )}
    </>
  )
}

export function WorkspaceMenu({
  account,
  mobile = false,
  collapsed,
}: {
  account: Account
  mobile?: boolean
  collapsed?: boolean
}) {
  const { view, createProject, saveDocumentRef } = useProject()
  const switchProject = useSwitchProject()
  const projectPage = useRouterState({
    select: (s) => ['/board', '/issues', '/docs'].includes(s.location.pathname),
  })
  const current = mobile && projectPage ? view?.current : null
  const hydrated = useHydrated()
  const navigate = useNavigate()
  const trigger = useRef<HTMLButtonElement>(null)
  const [create, setCreate] = useState(false)
  const [error, setError] = useState(false)
  const active = account.workspaces.find((w) => w.id === account.active.id)!
  async function switchTo(workspaceId: string) {
    try {
      if (saveDocumentRef.current && !(await saveDocumentRef.current())) return
      const result = await updateAccount({ data: { action: 'switch', workspaceId } })
      if (result.error) setError(true)
      else enterWorkspace()
    } catch {
      setError(true)
    }
  }
  return (
    <div className="min-w-0 max-md:flex-1">
      <DropdownMenu>
        <SidebarHint label={collapsed && 'Workspace · ' + active.name}>
          <DropdownMenuTrigger
            ref={trigger}
            disabled={!hydrated}
            aria-label={
              current
                ? 'Switch project or workspace, ' + current.name + ', ' + active.name
                : 'Switch workspace, ' + active.name
            }
            className={cn(
              'flex h-11 w-full items-center gap-2.5 transition-colors md:bg-background md:rounded-md md:border md:hover:border-divider md:aria-expanded:border-divider',
              collapsed ? 'justify-center' : 'md:px-2.5',
            )}
          >
            {current ? (
              <>
                <ProjectTile id={current.id} large className="size-7" />
                <span className="min-w-0 text-left leading-tight">
                  <span className="block truncate text-[17px] font-semibold tracking-tight">
                    {current.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {active.name}
                  </span>
                </span>
              </>
            ) : (
              <WorkspaceLabel workspace={active} image={account.image} compact={collapsed} />
            )}
            {!collapsed && <ChevronsUpDown size={14} className="shrink-0 text-muted-foreground" />}
          </DropdownMenuTrigger>
        </SidebarHint>
        <DropdownMenuContent
          align="start"
          side={collapsed ? 'right' : 'bottom'}
          sideOffset={collapsed ? 16 : 4}
          className="min-w-56"
        >
          {mobile && view && view.projects.length > 0 && (
            <>
              <DropdownMenuGroup>
                <DropdownMenuLabel>Projects</DropdownMenuLabel>
                {view.projects.map((p) => (
                  <DropdownMenuItem
                    key={p.id}
                    className="gap-2.5 p-2"
                    onClick={() => switchProject(p.id)}
                  >
                    <ProjectTile id={p.id} />
                    <span className="truncate">{p.name}</span>
                    {view.current?.id === p.id && <Check size={14} className="ml-auto" />}
                  </DropdownMenuItem>
                ))}
                {view.canManage && (
                  <DropdownMenuItem className="gap-2.5 p-2" onClick={createProject}>
                    <Plus size={16} />
                    New project
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuGroup>
            <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
            {account.workspaces.map((workspace) => (
              <DropdownMenuItem
                key={workspace.id}
                className="gap-2.5 p-2"
                onClick={() => switchTo(workspace.id)}
              >
                <WorkspaceLabel workspace={workspace} image={account.image} />
                {active.id === workspace.id && <Check size={14} />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="gap-2.5 p-2"
            onClick={() => navigate({ to: '/stats', search: {} })}
          >
            <BarChart3 size={16} />
            Statistics
          </DropdownMenuItem>
          <DropdownMenuItem className="gap-2.5 p-2" onClick={() => setCreate(true)}>
            <Plus size={16} />
            Create workspace
          </DropdownMenuItem>
          {!active.personalOwnerId && account.active.role !== 'member' && (
            <DropdownMenuItem
              className="gap-2.5 p-2"
              onClick={() => navigate({ to: '/settings', hash: 'invite' })}
            >
              <UserPlus size={16} />
              Invite members
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {create && <CreateWorkspace trigger={trigger} close={() => setCreate(false)} />}
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          Unable to switch workspaces.
        </p>
      )}
    </div>
  )
}
