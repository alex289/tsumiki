import { useProject } from './projects'
import { Menu } from '@base-ui/react/menu'
import { useHydrated, useNavigate } from '@tanstack/react-router'
import { Check, ChevronsUpDown, Plus, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { updateAccount } from '../lib/account'
import type { Account } from '../server/domain/workspaces'

const item =
  'flex w-full cursor-pointer items-center gap-2.5 rounded-md p-2 text-left outline-none data-highlighted:bg-accent'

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
  const { view, createProject } = useProject()
  const current = mobile ? view?.current : null
  const hydrated = useHydrated()
  const navigate = useNavigate()
  const [error, setError] = useState(false)
  const active = account.workspaces.find((w) => w.id === account.active.id)!
  async function switchTo(workspaceId: string) {
    try {
      const result = await updateAccount({ data: { action: 'switch', workspaceId } })
      if (result.error) setError(true)
      // The consent page needs its signed request after the switch.
      else
        location.replace(
          location.pathname + (location.pathname === '/authorize' ? location.search : ''),
        )
    } catch {
      setError(true)
    }
  }
  return (
    <div className="min-w-0 max-md:flex-1">
      <Menu.Root>
        <Menu.Trigger
          disabled={!hydrated}
          aria-label={
            current
              ? 'Switch project or workspace, ' + current.name + ', ' + active.name
              : 'Switch workspace, ' + active.name
          }
          className="flex h-11 w-full items-center gap-2.5 md:rounded-md md:border bg-background md:px-2.5"
        >
          {current ? (
            <>
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-brand font-bold text-white text-xs">
                {current.key[0]}
              </span>
              <span className="text-left leading-tight min-w-0">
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
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="start" sideOffset={4} className="z-20">
            <Menu.Popup className="max-h-[var(--available-height)] w-[var(--anchor-width)] overflow-auto rounded-lg border bg-popover p-1 shadow-lg">
              {mobile && view && view.projects.length > 0 && (
                <>
                  <div className="px-2 pt-2 pb-1 text-xs text-muted-foreground">Projects</div>
                  {view.projects.map((p) => (
                    <Menu.Item
                      className={item}
                      key={p.id}
                      onClick={() => navigate({ to: '/', search: { project: p.id } })}
                    >
                      <span className="truncate">{p.name}</span>
                      {current?.id === p.id && <Check size={14} />}
                    </Menu.Item>
                  ))}
                  {view.canManage && (
                    <Menu.Item className={item} onClick={createProject}>
                      <Plus size={16} />
                      New project
                    </Menu.Item>
                  )}
                  <Menu.Separator className="my-1 border-t" />
                </>
              )}
              <div className="px-2 pt-2 pb-1 text-xs text-muted-foreground">Workspaces</div>
              {account.workspaces.map((workspace) => (
                <Menu.Item
                  className={item}
                  key={workspace.id}
                  onClick={() => switchTo(workspace.id)}
                >
                  <WorkspaceLabel workspace={workspace} />
                  {active.id === workspace.id && <Check size={14} />}
                </Menu.Item>
              ))}
              <Menu.Separator className="my-1 border-t" />
              <Menu.Item
                className={item}
                onClick={() => navigate({ to: '/settings', hash: 'create-workspace' })}
              >
                <Plus size={16} />
                Create workspace
              </Menu.Item>
              {!active.personalOwnerId && account.active.role !== 'member' && (
                <Menu.Item
                  className={item}
                  onClick={() => navigate({ to: '/settings', hash: 'invite' })}
                >
                  <UserPlus size={16} />
                  Invite members
                </Menu.Item>
              )}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          Unable to switch workspaces.
        </p>
      )}
    </div>
  )
}
