import { useProject, useSwitchProject } from './projects'
import { useHydrated, useNavigate, useRouterState } from '@tanstack/react-router'
import { Check, ChevronsUpDown, Plus, UserPlus } from 'lucide-react'
import { useRef, useState } from 'react'
import { CreateWorkspace, enterWorkspace } from './create-workspace'
import { updateAccount } from '../lib/account'
import type { Account } from '../server/domain/workspaces'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

function WorkspaceLabel({ workspace }: { workspace: Account['workspaces'][number] }) {
  return (
    <>
      <span className="grid size-[26px] shrink-0 place-items-center rounded-[7px] bg-border text-[11px] font-semibold">
        {workspace.name.slice(0, 2).toUpperCase()}
      </span>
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
    </>
  )
}

export function WorkspaceMenu({ account, mobile = false }: { account: Account; mobile?: boolean }) {
  const { view, createProject, saveDocumentRef } = useProject()
  const switchProject = useSwitchProject()
  const projectPage = useRouterState({
    select: (s) => ['/', '/issues', '/docs'].includes(s.location.pathname),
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
        <DropdownMenuTrigger
          ref={trigger}
          disabled={!hydrated}
          aria-label={
            current
              ? 'Switch project or workspace, ' + current.name + ', ' + active.name
              : 'Switch workspace, ' + active.name
          }
          className="flex h-11 w-full items-center gap-2.5 bg-background md:rounded-md md:border md:px-2.5"
        >
          {current ? (
            <>
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-brand text-xs font-bold text-white">
                {current.key[0]}
              </span>
              <span className="min-w-0 text-left leading-tight">
                <span className="block truncate text-[17px] font-semibold tracking-tight">
                  {current.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">{active.name}</span>
              </span>
            </>
          ) : (
            <WorkspaceLabel workspace={active} />
          )}
          <ChevronsUpDown size={14} className="text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={4} className="w-(--anchor-width)">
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
                <WorkspaceLabel workspace={workspace} />
                {active.id === workspace.id && <Check size={14} />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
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
