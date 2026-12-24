import { createFileRoute } from '@tanstack/react-router'
import { List } from 'lucide-react'
import { useFilters } from '../components/filters'
import { Labels, StatusIcon } from '../components/issue-badges'
import { IssueDetail } from '../components/issue-detail'
import { useItems } from '../components/item-actions'
import { ItemGroup, ItemRow } from '../components/item-row'
import { EmptyState, ProjectPage } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'
import { ProjectSettings } from '../components/project-settings'
import { useNow } from '../components/use-now'
import { local, todoGroup } from '../lib/dates'

export const Route = createFileRoute('/issues')({ component: Issues })
function Issues() {
  const { issue } = Route.useSearch()
  return issue ? <IssueDetail key={issue} issueId={issue} /> : <IssueList />
}
function IssueList() {
  const { view, account } = useProject()
  const { tabs, panel, issues } = useFilters('list')
  useItems(view?.issues, view?.statuses)
  const now = useNow()
  const zone = account.timeZone
  const today = local(now, zone).toPlainDate().toString()
  return (
    <ProjectPage section="issues" actions={<ProjectSettings />}>
      {!view?.current ? (
        <ProjectStart />
      ) : (
        <>
          {tabs}
          {panel}
          {!issues.length ? (
            <EmptyState icon={List}>
              {view.issues.length
                ? 'No issues match these filters'
                : 'No issues yet. Press C to create one.'}
            </EmptyState>
          ) : (
            <div className="grid gap-4 p-3 md:p-6">
              {view.statuses.map((status) => {
                const rows = issues.filter((i) => i.statusId === status.id)
                const closed = status.category === 'Done' || status.category === 'Cancelled'
                if (!rows.length) return null
                return (
                  <ItemGroup
                    key={status.id}
                    title={status.name}
                    count={rows.length}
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
                        overdue={!closed && todoGroup(i, now, zone) === 'Overdue'}
                        effort={i.effort}
                        reminders={!!i.reminders.length}
                        labels={<Labels issue={i} />}
                      />
                    ))}
                  </ItemGroup>
                )
              })}
            </div>
          )}
        </>
      )}
    </ProjectPage>
  )
}
