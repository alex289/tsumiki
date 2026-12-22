import { createFileRoute, Link } from '@tanstack/react-router'
import { IssueDetail } from '../components/issue-detail'
import { List } from 'lucide-react'
import { Page, EmptyState } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'
import { NewIssue } from '../components/issue-form'
import { StatusIcon, Labels, Avatar, Priority } from '../components/issue-badges'
import { useFilters } from '../components/filters'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table'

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
            <Table className="min-w-[740px] text-[13px]">
              <TableHeader className="bg-muted text-xs">
                <TableRow className="hover:bg-transparent">
                  {['Issue', 'Status', 'Priority', 'Labels', 'Effort', 'Assignee'].map((h) => (
                    <TableHead scope="col" className="px-4 py-2.5 text-subtle first:pl-6" key={h}>
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {issues.map((i) => {
                  const status = view.statuses.find((s) => s.id === i.statusId)!
                  return (
                    <TableRow key={i.id}>
                      <TableCell className="px-4 py-3 pl-6 whitespace-normal">
                        <Link
                          to="/issues"
                          search={{ project: i.projectId!, issue: i.id }}
                          aria-label={i.key + ' ' + i.title}
                          className="flex items-center gap-3 text-left font-medium hover:underline"
                        >
                          <span className="font-mono text-xs font-normal whitespace-nowrap text-muted-foreground">
                            {i.key}
                          </span>
                          <span className="wrap-anywhere">{i.title}</span>
                        </Link>
                      </TableCell>
                      <TableCell className="px-4">
                        <span className="inline-flex items-center gap-2 whitespace-nowrap">
                          <StatusIcon status={status} />
                          {status.name}
                        </span>
                      </TableCell>
                      <TableCell className="px-4">
                        <span className="inline-flex items-center gap-2">
                          <Priority value={i.priority} />
                          {i.priority}
                        </span>
                      </TableCell>
                      <TableCell className="px-4 whitespace-normal">
                        <div className="flex flex-wrap gap-1">
                          <Labels issue={i} />
                        </div>
                      </TableCell>
                      <TableCell className="px-4">{i.effort ?? '—'}</TableCell>
                      <TableCell className="px-4">
                        <span className="inline-flex items-center gap-1.5">
                          <Avatar id={i.assigneeId} />
                          {account.members.find((m) => m.userId === i.assigneeId)?.name ??
                            (i.assigneeId ? 'Former member' : 'Unassigned')}
                        </span>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </>
      )}
    </Page>
  )
}
