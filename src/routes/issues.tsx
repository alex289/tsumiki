import { createFileRoute, Link } from '@tanstack/react-router'
import { IssueDetail } from '../components/issue-detail'
import { List } from 'lucide-react'
import { Page, EmptyState } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'
import { NewIssue } from '../components/issue-form'
import { StatusIcon, Labels, Avatar, Priority } from '../components/issue-badges'
import { useFilters } from '../components/filters'

export const Route = createFileRoute('/issues')({ component: Issues })
function Issues() {
  const { view, account } = useProject()
  const { button, panel, issues } = useFilters('list')
  const { issue } = Route.useSearch()
  if (issue) return <IssueDetail key={issue} issueId={issue} />
  return (
    <Page
      title="Issues"
      project
      issueViews
      actions={
        view?.current && (
          <>
            {button}
            <NewIssue />
          </>
        )
      }
    >
      {!view?.current ? (
        <ProjectStart />
      ) : (
        <>
          {panel}
          {!issues.length ? (
            <EmptyState icon={List}>
              {view.issues.length ? 'No issues match these filters' : 'No issues yet'}
            </EmptyState>
          ) : (
            <div className="relative overflow-auto">
              <table className="min-w-[740px] w-full text-left text-[13px]">
                <thead className="bg-muted text-xs text-subtle">
                  <tr>
                    {['Issue', 'Status', 'Priority', 'Labels', 'Effort', 'Assignee'].map((h) => (
                      <th
                        scope="col"
                        className="border-b px-4 py-2.5 font-medium first:pl-6"
                        key={h}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {issues.map((i) => {
                    const status = view.statuses.find((s) => s.id === i.statusId)!
                    return (
                      <tr key={i.id} className="border-b hover:bg-muted">
                        <td className="py-3 px-4 pl-6">
                          <Link
                            to="/issues"
                            search={{ project: i.projectId!, issue: i.id }}
                            aria-label={i.key + ' ' + i.title}
                            className="text-left hover:underline flex gap-3 items-center font-medium"
                          >
                            <span className="font-mono font-normal text-xs text-muted-foreground whitespace-nowrap">
                              {i.key}
                            </span>
                            <span className="wrap-anywhere">{i.title}</span>
                          </Link>
                        </td>
                        <td className="px-4">
                          <span className="inline-flex items-center gap-2 whitespace-nowrap">
                            <StatusIcon status={status} />
                            {status.name}
                          </span>
                        </td>
                        <td className="px-4">
                          <span className="inline-flex items-center gap-2">
                            <Priority value={i.priority} />
                            {i.priority}
                          </span>
                        </td>
                        <td className="px-4">
                          <div className="flex flex-wrap gap-1">
                            <Labels issue={i} />
                          </div>
                        </td>
                        <td className="px-4">{i.effort ?? '—'}</td>
                        <td className="px-4">
                          <span className="inline-flex items-center gap-1.5">
                            <Avatar id={i.assigneeId} />
                            {account.members.find((m) => m.userId === i.assigneeId)?.name ??
                              (i.assigneeId ? 'Former member' : 'Unassigned')}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Page>
  )
}
