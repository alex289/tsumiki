import { createFileRoute } from '@tanstack/react-router'
import { List } from 'lucide-react'
import { useMemo } from 'react'
import { useFilters } from '../components/filters'
import { Labels, StatusIcon, type Status } from '../components/issue-badges'
import { IssueDetail } from '../components/issue-detail'
import { useItems } from '../components/item-actions'
import { Columns, ItemGroup, ItemRow } from '../components/item-row'
import { EmptyState, ProjectPage } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'
import { useSelectable } from '../components/selection'
import { ProjectSettings } from '../components/project-settings'
import { useNow } from '../components/use-now'
import { local, todoGroup } from '../lib/dates'
import { isSnoozed } from '../lib/snooze'

export const Route = createFileRoute('/issues')({ component: Issues })
function Issues() {
  const { issue } = Route.useSearch()
  return issue ? <IssueDetail key={issue} issueId={issue} /> : <IssueList />
}
function IssueList() {
  const { view, account } = useProject()
  const { views, toggle, panel, issues } = useFilters('list')
  useItems(view?.issues, view?.statuses, view?.labels, view?.current?.effortMode)
  // The filters return a new array each time, although the issues are the same.
  const shown = issues.map((i) => i.id).join()
  const rows = useMemo(
    () => view?.issues.filter((i) => shown.split(',').includes(i.id)),
    [view?.issues, shown],
  )
  useSelectable(rows)
  const now = useNow()
  const zone = account.timeZone
  const today = local(now, zone).toPlainDate().toString()
  const waiting = (s: Status) => s.category === 'Backlog' || s.category === 'Todo'
  function list(status: Status) {
    const rows = issues.filter((i) => i.statusId === status.id)
    const closed = status.category === 'Done' || status.category === 'Cancelled'
    if (!rows.length) return null
    return (
      <ItemGroup
        key={status.id}
        title={status.name}
        items={rows}
        icon={<StatusIcon status={status} />}
        // A list of closed issues alone would look empty when it starts collapsed.
        collapsed={closed && rows.length < issues.length}
      >
        {rows.map((i) => (
          <ItemRow
            key={i.id}
            item={i}
            status={status}
            today={today}
            overdue={!closed && !isSnoozed(i, now) && todoGroup(i, now, zone) === 'Overdue'}
            effort={i.effort}
            everyone
            reminders={!!i.reminders.length}
            labels={<Labels issue={i} />}
          />
        ))}
      </ItemGroup>
    )
  }
  return (
    <ProjectPage
      section="issues"
      views={view?.current && views}
      actions={
        <>
          {view?.current && toggle}
          <ProjectSettings />
        </>
      }
    >
      {!view?.current ? (
        <ProjectStart />
      ) : (
        <>
          {panel}
          {!issues.length ? (
            <EmptyState icon={List}>
              {view.issues.length
                ? 'No issues match these filters'
                : 'No issues yet. Press C to create one.'}
            </EmptyState>
          ) : (
            <div className="@container/page p-3 md:p-4 [body:has(#selection-bar)_&]:pb-24">
              <Columns>
                {[
                  // Work that is waiting, and next to it work that has started.
                  view.statuses.filter(waiting).map(list),
                  view.statuses.filter((s) => !waiting(s)).map(list),
                ]}
              </Columns>
            </div>
          )}
        </>
      )}
    </ProjectPage>
  )
}
