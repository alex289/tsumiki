import { createFileRoute, redirect } from '@tanstack/react-router'
import { CircleCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ItemGroup, ItemRow } from '../components/item-row'
import { useItems } from '../components/item-actions'
import { EmptyState, Page } from '../components/page'
import { useProject } from '../components/projects'
import { Badge } from '../components/ui/badge'
import { useNow } from '../components/use-now'
import { updateAccount } from '../lib/account'
import { local, todoGroup } from '../lib/dates'
import { byDue, workGroup, workGroups } from '../lib/work'

export const Route = createFileRoute('/')({
  // The board lived here before. Keep its bookmarks working.
  beforeLoad: ({ search }) => {
    if (search.project) throw redirect({ to: '/board', search })
  },
  component: MyWork,
})

function MyWork() {
  const { account, view } = useProject()
  const [failed, setFailed] = useState(false)
  const now = useNow()
  const zone = account.timeZone
  const today = local(now, zone).toPlainDate().toString()
  const work = view?.work
  useItems(work?.items, work?.statuses)
  const groups = useMemo(() => {
    const result = new Map<string, NonNullable<typeof work>['items']>()
    for (const item of work?.items ?? []) {
      const status = work?.statuses.find((s) => s.id === item.statusId)
      const group = workGroup(item, status?.category === 'In Progress', now, zone)
      result.set(group, [...(result.get(group) ?? []), item])
    }
    return result
  }, [work, now, zone])
  async function switchTo(workspaceId: string, search: Record<string, string>) {
    setFailed(false)
    try {
      const result = await updateAccount({ data: { action: 'switch', workspaceId } })
      if (result.error) throw new Error(result.error)
      location.assign('/?' + new URLSearchParams(search))
    } catch {
      setFailed(true)
    }
  }
  const open = workGroups.slice(0, 7).some((name) => groups.has(name))
  return (
    <Page title="My work" hint="Issues and todos from all your workspaces">
      {failed && (
        <p role="alert" className="p-4 text-destructive">
          Could not open this item. Check your workspace access and try again.
        </p>
      )}
      {!work ? (
        <output className="block p-5 text-subtle">Loading your work…</output>
      ) : (
        <div className="mx-auto max-w-[960px] p-2 md:px-5 md:py-4">
          {!open && (
            <EmptyState icon={CircleCheck}>
              Nothing to do right now. Press C to add a todo or an issue.
            </EmptyState>
          )}
          {workGroups.map((name) => {
            const rows = groups.get(name)
            if (!rows) return null
            return (
              <ItemGroup
                key={name}
                title={name}
                count={rows.length}
                tone={name === 'Overdue' ? 'text-destructive' : undefined}
                collapsed={name === 'Completed' || name === 'Assigned to others'}
              >
                {rows.sort(byDue).map((item) => {
                  const workspace = account.workspaces.find((w) => w.id === item.workspaceId)?.name
                  const foreign = item.workspaceId !== account.active.id
                  return (
                    <ItemRow
                      key={item.id}
                      item={item}
                      today={today}
                      status={work.statuses.find((s) => s.id === item.statusId)}
                      overdue={todoGroup(item, now, zone) === 'Overdue'}
                      recurrence={item.recurrence}
                      reminders={!!item.reminders.length}
                      place={
                        foreign
                          ? workspace + (item.project ? ' / ' + item.project.name : '')
                          : item.project?.name
                      }
                      open={
                        foreign
                          ? () =>
                              void switchTo(
                                item.workspaceId,
                                item.projectId ? { peek: item.id } : { todo: item.id },
                              )
                          : undefined
                      }
                      labels={
                        item.labels.length
                          ? item.labels.map((l) => (
                              <Badge
                                key={l.id}
                                variant="outline"
                                className="min-w-0 gap-1.5 text-[11px] font-normal text-secondary-foreground"
                              >
                                <span
                                  className="size-1.5 shrink-0 rounded-full"
                                  style={{ background: l.color }}
                                />
                                <span className="truncate">{l.name}</span>
                              </Badge>
                            ))
                          : undefined
                      }
                    />
                  )
                })}
              </ItemGroup>
            )
          })}
        </div>
      )}
    </Page>
  )
}
