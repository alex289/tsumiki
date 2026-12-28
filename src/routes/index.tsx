import { createFileRoute, redirect } from '@tanstack/react-router'
import { CircleCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { WorkHeader } from '../components/work-header'
import { LabelChip } from '../components/issue-badges'
import { Columns, ItemGroup, ItemRow } from '../components/item-row'
import { ListSkeleton } from '../components/ui/skeleton'
import { useSelectable } from '../components/selection'
import { useItems } from '../components/item-actions'
import { EmptyState } from '../components/page'
import { useProject } from '../components/projects'
import { useNow } from '../components/use-now'
import { updateAccount } from '../lib/account'
import { local, todoGroup } from '../lib/dates'
import { isSnoozed } from '../lib/snooze'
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
  useItems(work?.items, work?.statuses, work?.labels)
  const own = useMemo(
    () => work?.items.filter((i) => i.workspaceId === account.active.id),
    [work, account.active.id],
  )
  useSelectable(own)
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
  const size = (...names: (typeof workGroups)[number][]) =>
    names.reduce((sum, name) => sum + (groups.get(name)?.length ?? 0), 0)
  const open = size(...workGroups.slice(0, 7))
  function list(name: (typeof workGroups)[number]) {
    const rows = groups.get(name)
    if (!rows || !work) return null
    const sorted =
      name === 'Snoozed'
        ? [...rows].sort(
            (a, b) =>
              (a.snoozedUntil?.getTime() ?? Infinity) - (b.snoozedUntil?.getTime() ?? Infinity),
          )
        : [...rows].sort(byDue)
    return (
      <ItemGroup
        key={name}
        title={name}
        items={rows}
        tone={name === 'Overdue' ? 'text-destructive' : undefined}
        collapsed={name === 'Completed' || name === 'Assigned to others' || name === 'Snoozed'}
      >
        {sorted.map((item) => {
          const workspace = account.workspaces.find((w) => w.id === item.workspaceId)?.name
          const foreign = item.workspaceId !== account.active.id
          return (
            <ItemRow
              key={item.id}
              item={item}
              today={today}
              status={work.statuses.find((s) => s.id === item.statusId)}
              overdue={!isSnoozed(item, now) && todoGroup(item, now, zone) === 'Overdue'}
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
                  ? item.labels.map((l) => <LabelChip key={l.id} label={l} />)
                  : undefined
              }
            />
          )
        })}
      </ItemGroup>
    )
  }
  return (
    <div className="@container/page grid grid-cols-1 gap-3 p-3 md:p-4 [body:has(#selection-bar)_&]:pb-24">
      <WorkHeader
        date={now.toLocaleDateString('en-GB', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          timeZone: zone,
        })}
        stats={[
          { label: 'Open', value: work && open },
          {
            label: 'Overdue',
            group: 'Overdue',
            value: work && size('Overdue'),
            dot: 'bg-destructive',
          },
          { label: 'Today', group: 'Today', value: work && size('Today'), dot: 'bg-in-progress' },
          {
            label: 'This week',
            group: 'This week',
            value: work && size('This week'),
            dot: 'bg-brand',
          },
        ]}
      />
      {failed && (
        <p role="alert" className="px-1 text-destructive">
          Could not open this item. Check your workspace access and try again.
        </p>
      )}
      {!work ? (
        <ListSkeleton label="Loading your work…" />
      ) : (
        <>
          {!open && (
            <EmptyState icon={CircleCheck}>
              Nothing to do right now. Press C to add a todo or an issue.
            </EmptyState>
          )}
          {/* What is due now, and next to it what can wait. */}
          <Columns>{[workGroups.slice(0, 4).map(list), workGroups.slice(4).map(list)]}</Columns>
        </>
      )}
    </div>
  )
}
